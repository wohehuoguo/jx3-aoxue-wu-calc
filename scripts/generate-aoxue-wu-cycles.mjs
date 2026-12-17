/**
 * 苍生铸世（50级）傲血战意·悟 16帧/秒 马下力破流循环模拟器
 * 严格按游戏内实拍武学面板与 skills.tab 实现：
 * - 穿云·悟：无CD，壹式(325)/贰式(396)两段交替（Buff 71000 持续3s）；秘章命中流血+10%会心(8s)
 * - 龙吟·悟：8s CD，挂流血+减绝技1s；秘章命中自身伤害+15%(14s)
 * - 龙牙·悟：8s CD，减绝技1s，命中流血叠骠骑(5%×2层,10s)；秘章命中流血8s内可再施展1次（双连发）
 * - 灭·悟：15s CD，挂流血+减绝技2s；绝篇获10s「徐如林」（马下命中减全部对阵招式1s CD，每秒至多触发1次）
 * - 霹雳·悟：15s-3s(秘章)=12s CD，减绝技2s；秘章10s外功会心+15%
 * - 力破万钧·悟：60s CD（靠对阵招式刷CD至~23s），运功1s(16f吃加速)，徐如林期间+10%增伤(15s)
 * - 流血·悟(DOT)：南征·悟 Buff 70135 最多3层，28f×8跳（14s）
 *
 * 生成全部 10 档加速区间 × 5 档延迟的双循环 JSON：
 * 1. 武学助手_紫武.json（含武学助手 2 帧固有轮询）
 * 2. 理论手打上限_紫武.json（0 帧轮询 + 标准起手爆发序列）
 */
import fs from 'node:fs'
import path from 'node:path'

const FPS = 16
const LEVEL = 50
const HASTE_COEF = 10.21 * (33 * LEVEL - 660) // 10107.9

const actualFrames = (baseFrames, hasteVal) => {
  const hastePct = Math.min(256, Math.floor((1024 * hasteVal) / HASTE_COEF))
  return Math.floor((1024 * baseFrames) / (hastePct + 1024))
}

// 10 个完整覆盖 1s GCD (16f) 与 南征·悟 流血 DOT (28f) 的加速区间并集
const HASTE_RANGES = [
  { level: 0, range: [0, 10], sample: 0 },
  { level: 1, range: [10, 376], sample: 10 },
  { level: 2, range: [376, 682], sample: 376 },
  { level: 3, range: [682, 780], sample: 682 },
  { level: 4, range: [780, 1215], sample: 780 },
  { level: 5, range: [1215, 1452], sample: 1215 },
  { level: 6, range: [1452, 1688], sample: 1452 },
  { level: 7, range: [1688, 2202], sample: 1688 },
  { level: 8, range: [2202, 2340], sample: 2202 },
  { level: 9, range: [2340, 99999], sample: 2340 },
]

// 团队增益轴（与引擎快照保持一致）
const getRaidSnapshotBuffs = (frame) => {
  const buffs = []
  if (frame < 30 * FPS) {
    buffs.push('号令三军_快照_一鼓')
  } else if (frame < 60 * FPS) {
    buffs.push('号令三军_快照_二鼓')
  }
  if (frame % (120 * FPS) < 30 * FPS) {
    buffs.push('仙王蛊鼎_快照')
  }
  if (frame % (30 * FPS) < 15 * FPS) {
    buffs.push('寒啸千军_快照')
  }
  if (frame % (120 * FPS) < 8 * FPS) {
    buffs.push('朝圣_快照')
  }
  if (frame % (180 * FPS) < 8 * FPS) {
    buffs.push('圣浴明心_快照')
  }
  if (frame % (50 * FPS) < 30 * FPS) {
    buffs.push('飘黄_快照')
  }
  return buffs
}

/**
 * 模拟一次傲血战意·悟 16帧/秒 马下力破万钧循环（打满 targetLipoWaves 波力破爆发并完整收尾）
 */
function simulateAoxueWu(
  hasteVal,
  delayFrames,
  targetLipoWaves = 11,
  useAssistant = true,
) {
  const T_SAFE_MAX = 400 * FPS
  const gcdF = actualFrames(16, hasteVal)
  const lipoCastF = actualFrames(16, hasteVal) // 力破万钧·悟 运功 1 秒（16f 吃加速）
  const bleedInt = actualFrames(28, hasteVal) // 南征·悟 Buff 70135：28f × 8跳

  let t = 0
  const cd = { 力破: 0, 霹雳: 0, 灭: 0, 龙吟: 0, 龙牙: 0 }
  // 《龙牙·悟》秘章：命中流血目标可在 8 秒内再次施展一次（双连发）
  let longyaFollowupEnd = 0
  // 穿云·悟 贰式窗口（Buff 71000 持续 3 秒 = 48f）
  let chuanyun2End = 0

  // 苍生铸世无猴戏标准起手：龙吟 → 穿云 → 灭 → 霹雳 → 龙牙 → 龙牙 → 力破 → 助手/手打循环
  const opener = ['龙吟', '穿云', '灭', '霹雳', '龙牙', '龙牙', '力破']
  let openerIdx = 0

  let lipoWaves = 0
  let lipoBuffEnd = 0 // 力破徐如林 +10% 增伤 15s (240f)
  let xurulinStart = -1 // Buff 70044 徐如林起始帧（Count: 10, Interval: 16）
  let xurulinEnd = 0 // 《灭·悟》绝篇 徐如林 10s (160f)
  let xurulinLastTickBucket = -1 // 每 16 帧（1 秒）tick 窗口至多触发一次减 CD
  let longyinBuffEnd = 0 // 《龙吟·悟》秘章 +15% 增伤 14s (224f)
  let xwStacks = 0 // 骁武·悟 最多 5 层（+4%/层，持续 8s = 128f）
  let xwEnd = 0
  let pqStacks = 0 // 骠骑·悟 最多 2 层（+5%/层，持续 10s = 160f）
  let pqEnd = 0
  let cyCritEnd = 0 // 《穿云·悟》秘章 +10% 会心 8s (128f)
  let plCritEnd = 0 // 《霹雳·悟》秘章 +15% 会心 10s (160f)

  // 风特效腰坠（180s CD，持续 15s，对齐力破爆发开启）
  let windPendantReady = 0
  let windPendantEnd = 0

  // 南征·悟 流血 DOT（最多 3 层，28f × 8 跳 = 14s）
  let bleedStacks = 0
  let bleedTicksLeft = 0
  let bleedNextTick = null
  let bleedTickCount = 0

  let castCount = 0
  const skillBuckets = new Map()
  const recordHit = (skillName, buffs, count = 1) => {
    if (!skillBuckets.has(skillName)) {
      skillBuckets.set(skillName, new Map())
    }
    const key = buffs.filter(Boolean).join(',')
    const m = skillBuckets.get(skillName)
    m.set(key, (m.get(key) || 0) + count)
  }

  const getPlayerBuffs = (now, { isLongya = false } = {}) => {
    const buffs = []
    if (now < longyinBuffEnd) {
      buffs.push('龙吟秘章增伤')
    }
    if (now < xwEnd && xwStacks > 0) {
      buffs.push(`骁武_${xwStacks}层`)
    }
    if (now < pqEnd && pqStacks > 0) {
      buffs.push(`骠骑_${pqStacks}层`)
    }
    if (now < lipoBuffEnd) {
      buffs.push('力破徐如林')
    }
    if (now < cyCritEnd) {
      buffs.push('穿云会心')
    }
    if (now < plCritEnd) {
      buffs.push('霹雳会心')
    }
    if (isLongya && bleedStacks > 0) {
      buffs.push('龙牙流血增伤')
    }
    if (now < windPendantEnd) {
      buffs.push('风特效_快照', '风特效_英雄_快照')
    }
    buffs.push(...getRaidSnapshotBuffs(now))
    return buffs
  }

  const onHit = (now) => {
    if (now >= xwEnd) xwStacks = 0
    xwStacks = Math.min(5, xwStacks + 1)
    xwEnd = now + 128
  }

  // 《灭·悟》绝篇 · 徐如林（Buff 70044: Count 10, Interval 16）：
  // 马下施展招式命中减少全部【对阵招式】1 秒（16f）调息，每 16 帧（1 秒）tick 窗口至多触发一次
  const triggerXurulinCdr = (now) => {
    if (now < xurulinEnd && xurulinStart >= 0) {
      const bucket = Math.floor((now - xurulinStart) / 16)
      if (bucket > xurulinLastTickBucket) {
        xurulinLastTickBucket = bucket
        cd.龙吟 = Math.max(now, cd.龙吟 - 16)
        cd.龙牙 = Math.max(now, cd.龙牙 - 16)
        cd.霹雳 = Math.max(now, cd.霹雳 - 16)
        cd.灭 = Math.max(now, cd.灭 - 16)
      }
    }
  }

  const reduceLipoCd = (now, seconds) => {
    cd.力破 = Math.max(now, cd.力破 - seconds * FPS)
  }

  const applyBleed = (now) => {
    bleedStacks = Math.min(3, bleedStacks + 1)
    bleedTicksLeft = 8
    if (bleedNextTick === null) {
      bleedNextTick = now + bleedInt
    }
  }

  const advanceEvents = (toT) => {
    while (bleedNextTick !== null && bleedNextTick <= toT) {
      const now = bleedNextTick
      recordHit('流血·悟(DOT)', getPlayerBuffs(now), bleedStacks)
      bleedTickCount += 1
      bleedTicksLeft -= 1
      if (bleedTicksLeft > 0) {
        bleedNextTick += bleedInt
      } else {
        bleedNextTick = null
        bleedStacks = 0
      }
    }
  }

  const getStopFrame = () => (lipoWaves >= targetLipoWaves ? lipoBuffEnd : T_SAFE_MAX)
  // 傲血战意·悟 96% 为 1.0s GCD 瞬发技能，武学助手轮询开销为 1 帧（区别于莫问·悟 3s 倒读条的 2 帧轮询）；
  // 仅运功招式「力破万钧·悟」收尾切招保留额外 1 帧（共 2 帧）轮询
  const effectiveDelay = delayFrames + (useAssistant ? 1 : 0)
  let extraNextPoll = 0

  const canCastLongya = (now) => (now < longyaFollowupEnd || now >= cd.龙牙) && bleedStacks > 0

  while (t < getStopFrame()) {
    const stepDelay = effectiveDelay + extraNextPoll
    extraNextPoll = 0
    if (castCount > 0 && stepDelay > 0) {
      const delayedT = t + stepDelay
      advanceEvents(delayedT)
      t = delayedT
      if (t >= getStopFrame()) break
    }

    let sk
    if (openerIdx < opener.length) {
      sk = opener[openerIdx++]
    } else if (useAssistant) {
      // 武学助手：按对阵/绝技就绪优先级直接出招（力破 → 灭 → 霹雳 → 龙牙 → 龙吟 → 穿云）
      if (t >= cd.力破 && t < xurulinEnd) {
        sk = '力破'
      } else if (t >= cd.灭) {
        sk = '灭'
      } else if (t >= cd.霹雳) {
        sk = '霹雳'
      } else if (canCastLongya(t)) {
        sk = '龙牙'
      } else if (t >= cd.龙吟) {
        sk = '龙吟'
      } else {
        sk = '穿云'
      }
    } else {
      // 理论手打上限（0 帧轮询）：优先保龙吟 15% 增伤与徐如林永动，绝不强插低伤穿云拖慢力破刷 CD
      if (t >= cd.龙吟 && t + 32 >= longyinBuffEnd) {
        sk = '龙吟'
      } else if (t >= cd.灭) {
        sk = '灭'
      } else if (t >= cd.力破 && t < xurulinEnd) {
        sk = '力破'
      } else if (t >= cd.霹雳) {
        sk = '霹雳'
      } else if (canCastLongya(t)) {
        sk = '龙牙'
      } else if (t >= cd.龙吟) {
        sk = '龙吟'
      } else {
        sk = '穿云'
      }
    }

    let stepFrames = gcdF

    if (sk === '力破') {
      // 对齐风特效腰坠（180s CD，持续 15s）
      if (t >= windPendantReady) {
        windPendantEnd = t + 15 * FPS
        windPendantReady = t + 180 * FPS
      }
      const hadXurulin = t < xurulinEnd
      // 运功 1 秒（16f 吃加速），在读条结束时命中结算
      const hitT = t + lipoCastF
      advanceEvents(hitT)
      lipoWaves += 1
      cd.力破 = hitT + 60 * FPS
      recordHit('力破万钧·悟', getPlayerBuffs(hitT))
      if (hadXurulin) {
        lipoBuffEnd = hitT + 15 * FPS
      }
      triggerXurulinCdr(hitT)
      onHit(hitT)
      if (useAssistant) extraNextPoll = 1 // 运功招式收尾切招额外 1 帧轮询
      castCount += 1
      t = hitT
      continue
    } else if (sk === '龙牙') {
      const isFollowup = t < longyaFollowupEnd
      if (isFollowup) {
        longyaFollowupEnd = 0
      } else {
        cd.龙牙 = t + 8 * FPS
        if (bleedStacks > 0) {
          longyaFollowupEnd = t + 8 * FPS
        }
      }
      recordHit('龙牙·悟', getPlayerBuffs(t, { isLongya: true }))
      if (bleedStacks > 0) {
        if (t >= pqEnd) pqStacks = 0
        pqStacks = Math.min(2, pqStacks + 1)
        pqEnd = t + 10 * FPS
      }
      reduceLipoCd(t, 1)
      triggerXurulinCdr(t)
      onHit(t)
    } else if (sk === '霹雳') {
      cd.霹雳 = t + 12 * FPS // 15s - 3s(秘章) = 12s
      recordHit('霹雳·悟', getPlayerBuffs(t))
      plCritEnd = t + 10 * FPS // 秘章 +15% 会心 持续 10s
      reduceLipoCd(t, 2)
      triggerXurulinCdr(t)
      onHit(t)
    } else if (sk === '灭') {
      // 若已在上一轮徐如林内，本次命中先结算旧徐如林减其他对阵 CD，再开启新 15s 灭 CD 与新 10s 徐如林
      triggerXurulinCdr(t)
      cd.灭 = t + 15 * FPS
      xurulinStart = t
      xurulinEnd = t + 10 * FPS
      xurulinLastTickBucket = -1
      recordHit('灭·悟', getPlayerBuffs(t))
      applyBleed(t)
      reduceLipoCd(t, 2)
      onHit(t)
    } else if (sk === '龙吟') {
      cd.龙吟 = t + 8 * FPS
      recordHit('龙吟·悟', getPlayerBuffs(t))
      longyinBuffEnd = t + 14 * FPS // 秘章 +15% 增伤 持续 14s
      applyBleed(t)
      reduceLipoCd(t, 1)
      triggerXurulinCdr(t)
      onHit(t)
    } else {
      // 穿云·悟 壹式 / 贰式两段交替
      const isSecond = t < chuanyun2End
      if (isSecond) {
        recordHit('穿云·悟·贰式', getPlayerBuffs(t))
        chuanyun2End = 0
      } else {
        recordHit('穿云·悟', getPlayerBuffs(t))
        chuanyun2End = t + 3 * FPS // Buff 71000 持续 3s
      }
      if (bleedStacks > 0) {
        cyCritEnd = t + 8 * FPS // 秘章命中流血 +10% 会心 持续 8s
      }
      triggerXurulinCdr(t)
      onHit(t)
    }

    castCount += 1
    const nextT = t + stepFrames
    advanceEvents(nextT)
    t = nextT
  }

  const finalFrame = Math.min(t, getStopFrame())
  const combatTime = finalFrame / FPS
  const 技能详情 = []
  for (const [skillName, bucketMap] of skillBuckets.entries()) {
    let totalCount = 0
    const 技能增益列表 = []
    for (const [buffKey, count] of bucketMap.entries()) {
      totalCount += count
      if (buffKey) {
        技能增益列表.push({ 增益名称: buffKey, 增益技能数: count })
      }
    }
    const item = {
      伤害层数: 1,
      技能名称: skillName,
      技能增益列表,
      技能数量: totalCount,
      // 流血(DOT) 最多 3 层合并展示跳数，与游戏内统计口径一致
      ...(skillName === '流血·悟(DOT)' ? { 统计次数: bleedTickCount } : {}),
      技能等级: 1,
    }
    技能详情.push(item)
  }

  return {
    战斗时间: Number(combatTime.toFixed(4)),
    技能详情,
  }
}

function buildCycleJson({ name, title, tag, note, targetLipoWaves, useAssistant, provider }) {
  const 循环详情 = []
  for (const h of HASTE_RANGES) {
    for (const delay of [0, 1, 2, 3, 4]) {
      const res = simulateAoxueWu(h.sample, delay, targetLipoWaves, useAssistant)
      循环详情.push({
        循环加速等级: h.level,
        循环加速值范围: h.range,
        循环延迟要求: delay,
        战斗时间: res.战斗时间,
        技能详情: res.技能详情,
      })
    }
  }

  return {
    备注: note,
    标记: tag,
    标题: title,
    额外配置信息: {},
    类型: '默认',
    名称: name,
    奇穴: ['骠骑·悟', '骁武·悟', '南征·悟', '力破万钧·悟'],
    起手Buff配置: {},
    强制加速要求: true,
    提供者: provider,
    循环详情,
  }
}

const outDir = path.resolve(process.cwd(), 'src/心法模块/心法/傲血战意_悟/计算循环')
fs.mkdirSync(outDir, { recursive: true })

const files = [
  {
    file: '武学助手_紫武.json',
    cfg: {
      name: '武学助手_紫武',
      title: '武学助手·紫武（10波力破）',
      tag: '紫武·助手',
      provider: '16帧武学助手模拟',
      note: '苍生铸世50级傲血战意·悟武学助手16帧模拟（瞬发1帧轮询/运功2帧轮询、标准无猴戏起手、灭绝篇永动徐如林减全对阵CD、龙吟15%秘章、霹雳12s+15%会心秘章、穿云两段+8s会心、龙牙双连发、力破60s刷CD，动态打满10波力破收尾）。',
      targetLipoWaves: 10,
      useAssistant: true,
    },
  },
  {
    file: '理论手打上限_紫武.json',
    cfg: {
      name: '理论手打上限_紫武',
      title: '理论手打上限·紫武（10波力破）',
      tag: '紫武·手打',
      provider: '16帧手打上限模拟',
      note: '苍生铸世50级傲血战意·悟理论手打上限16帧模拟（0帧轮询，标准龙吟→穿云→灭→霹雳→双龙牙→力破起手，优先高伤对阵招式刷力破CD，动态打满10波力破收尾）。',
      targetLipoWaves: 10,
      useAssistant: false,
    },
  },
]

for (const { file, cfg } of files) {
  const json = buildCycleJson(cfg)
  fs.writeFileSync(path.join(outDir, file), `${JSON.stringify(json, null, 2)}\n`)
  const slice10 = json.循环详情.find((x) => x.循环加速等级 === 1 && x.循环延迟要求 === 1)
  console.log(`\n=== ${cfg.title} (10速 1帧) 战斗时间=${slice10.战斗时间.toFixed(2)}s ===`)
  for (const s of slice10.技能详情) {
    console.log(
      `  ${s.技能名称}: 伤害段数=${s.技能数量}${s.统计次数 ? ` (统计跳数=${s.统计次数})` : ''}`,
    )
  }
}
