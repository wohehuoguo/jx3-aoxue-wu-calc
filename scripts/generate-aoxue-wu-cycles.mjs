/**
 * 苍生铸世（50级）傲血战意·悟 16帧/秒 马下力破流循环模拟器
 * 自动生成全部 10 档加速区间（覆盖 1s GCD 16f 与 南征·悟 流血 DOT 28f 完整并集）× 5 档延迟的双循环 JSON：
 * 1. 武学助手_紫武.json（含武学助手 2 帧固有轮询 + 助手优先级）
 * 2. 理论手打上限_紫武.json（无轮询 + 常规起手爆发与最优优先级）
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
  targetLipoWaves = 7,
  useAssistant = true,
) {
  const T_SAFE_MAX = 400 * FPS
  const gcdF = actualFrames(16, hasteVal)
  const bleedInt = actualFrames(28, hasteVal) // 南征·悟：流血间隔缩短0.25s → 1.75s(28f)

  let t = 0
  const cd = { 力破: 0, 霹雳: 0, 灭: 0, 龙吟: 0 }
  // 龙牙·悟 2层充能（6s 充能）
  let longyaCharges = 2
  let longyaRechargeStart = null

  const skillPriority = useAssistant
    ? ['力破', '灭', '霹雳', '龙牙', '龙吟']
    : ['力破', '龙牙', '霹雳', '灭', '龙吟']
  const opener = useAssistant ? [] : ['龙吟', '穿云', '灭', '霹雳', '龙牙', '龙牙', '力破']
  let openerIdx = 0

  let lipoWaves = 0
  let lipoBuffEnd = 0 // 力破徐如林 15s (240f)
  let xurulinEnd = 0 // 灭触发徐如林 10s (160f)
  let xwStacks = 0 // 骁武·悟 最多5层（每次命中+1，持续8s=128f）
  let xwEnd = 0
  let pqStacks = 0 // 骠骑·悟 最多2层（龙牙命中流血目标+1，持续10s=160f）
  let pqEnd = 0
  let cyCritEnd = 0 // 穿云命中流血会心Buff 6s (96f)
  let plCritEnd = 0 // 霹雳会心Buff 6s (96f)

  // 风特效腰坠（180s CD，持续 15s，对齐力破爆发开启）
  let windPendantReady = 0
  let windPendantEnd = 0

  // 南征·悟 流血 DOT（最多3层，14s = 8跳）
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
  const effectiveDelay = delayFrames + (useAssistant ? 2 : 0)

  while (t < getStopFrame()) {
    if (castCount > 0 && effectiveDelay > 0) {
      const delayedT = t + effectiveDelay
      advanceEvents(delayedT)
      t = delayedT
      if (t >= getStopFrame()) break
    }

    // 龙牙 2 层充能（6s = 96帧，徐如林期间略快按 5.5s = 88帧）
    const lyCd = t < xurulinEnd ? 88 : 96
    if (longyaCharges < 2 && longyaRechargeStart !== null) {
      while (longyaCharges < 2 && t >= longyaRechargeStart + lyCd) {
        longyaCharges += 1
        longyaRechargeStart = longyaCharges < 2 ? longyaRechargeStart + lyCd : null
      }
    }

    let sk
    if (openerIdx < opener.length) {
      sk = opener[openerIdx++]
    } else {
      sk =
        skillPriority.find((s) => {
          if (s === '龙牙') return longyaCharges > 0 && bleedStacks > 0
          return t >= cd[s]
        }) ?? '穿云'
    }

    if (sk === '力破') {
      if (t >= windPendantReady) {
        windPendantEnd = t + 15 * FPS
        windPendantReady = t + 180 * FPS
      }
      lipoWaves += 1
      cd.力破 = t + 40 * FPS
      if (t < xurulinEnd) {
        lipoBuffEnd = t + 15 * FPS
      } else {
        lipoBuffEnd = Math.max(lipoBuffEnd, t + 15 * FPS)
      }
      recordHit('力破万钧·悟', getPlayerBuffs(t))
      onHit(t)
    } else if (sk === '龙牙') {
      if (longyaCharges === 2) longyaRechargeStart = t
      longyaCharges = Math.max(0, longyaCharges - 1)
      recordHit('龙牙·悟', getPlayerBuffs(t, { isLongya: true }))
      if (bleedStacks > 0) {
        if (t >= pqEnd) pqStacks = 0
        pqStacks = Math.min(2, pqStacks + 1)
        pqEnd = t + 160
      }
      onHit(t)
    } else if (sk === '霹雳') {
      cd.霹雳 = t + 16 * FPS
      plCritEnd = t + 96
      recordHit('霹雳·悟', getPlayerBuffs(t))
      onHit(t)
    } else if (sk === '灭') {
      cd.灭 = t + 12 * FPS
      xurulinEnd = t + 160
      recordHit('灭·悟', getPlayerBuffs(t))
      applyBleed(t)
      onHit(t)
    } else if (sk === '龙吟') {
      cd.龙吟 = t + 8 * FPS
      recordHit('龙吟·悟', getPlayerBuffs(t))
      applyBleed(t)
      onHit(t)
    } else {
      recordHit('穿云·悟', getPlayerBuffs(t))
      if (bleedStacks > 0) {
        cyCritEnd = t + 96
      }
      onHit(t)
    }

    castCount += 1
    const nt = t + gcdF
    advanceEvents(nt)
    t = nt
  }

  const 技能详情 = []
  for (const [skillName, bucket] of skillBuckets.entries()) {
    let totalCount = 0
    const 技能增益列表 = []
    for (const [buffKey, cnt] of bucket.entries()) {
      totalCount += cnt
      if (buffKey) {
        技能增益列表.push({
          增益名称: buffKey,
          增益技能数: cnt,
        })
      }
    }
    技能详情.push({
      伤害层数: 1,
      技能名称: skillName,
      技能增益列表,
      技能数量: totalCount,
      ...(skillName === '流血·悟(DOT)' ? { 统计次数: bleedTickCount } : {}),
      技能等级: 1,
    })
  }

  return {
    战斗时间: Number((t / FPS).toFixed(4)),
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

const outDir = path.resolve('src/心法模块/心法/傲血战意_悟/计算循环')
fs.mkdirSync(outDir, { recursive: true })

const files = [
  {
    file: '武学助手_紫武.json',
    cfg: {
      name: '武学助手_紫武',
      title: '武学助手·紫武（7波力破）',
      tag: '紫武·助手',
      provider: '16帧武学助手模拟',
      note: '苍生铸世50级傲血战意·悟武学助手初版模拟（马下力破流，7波力破万钧爆发完整收尾约255~262秒），内置武学助手2帧固有轮询+网络延迟、南征3层流血与全部10档加速×5档延迟（待实测JCL精校）。',
      targetLipoWaves: 7,
      useAssistant: true,
    },
  },
  {
    file: '理论手打上限_紫武.json',
    cfg: {
      name: '理论手打上限_紫武',
      title: '理论手打上限·紫武（7波力破）',
      tag: '紫武·手打',
      provider: '16帧手打上限模拟',
      note: '苍生铸世50级傲血战意·悟理论手打上限初版模拟（马下力破流，无助手2帧轮询，含标准起手爆发），支持全部10档加速×5档延迟（待实测JCL精校）。',
      targetLipoWaves: 7,
      useAssistant: false,
    },
  },
]

for (const { file, cfg } of files) {
  const json = buildCycleJson(cfg)
  const outPath = path.join(outDir, file)
  fs.writeFileSync(outPath, JSON.stringify(json, null, 2))
  console.log(`Generated ${file}: ${json.循环详情.length} slices`)
}
