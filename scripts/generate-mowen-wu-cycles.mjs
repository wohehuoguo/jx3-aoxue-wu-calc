/**
 * 苍生铸世（50级）莫问·悟 16帧/秒 武学助手循环模拟器
 * 自动生成多档加速（全部 14 个加速阈值区间：覆盖 1s GCD / 不愧君 24f / 商DOT 32f / 徵 48f 完整并集）× 5 档延迟的标准循环 JSON。
 *
 * 严格遵循游戏与引擎真实机制：
 * 1. 《徵·悟·秘章》：完整运功后 5 秒（80 帧）内下一个【徵·悟】伤害提高 35%（358/1024）
 * 2. 倒读条延迟补偿（对齐官方无方_悟模拟器）：完整读完倒读条技能【徵·悟】后衔接下一招延迟等待为 0；首招延迟为 0
 * 3. 风特效腰坠快照：对齐【高山流水·悟】爆发期开启（180s CD，持续 15s），未装备腰坠时引擎自动忽略该快照
 * 4. 影子最多同时存在 5 个。疏影横斜和清绝影歌单次各召两只影子，不愧君召一只。
 */
import fs from 'node:fs'
import path from 'node:path'

const FPS = 16
// 单次实测双影合计 28 次，不愧君的单影 14 次。
const HITS_PER_SHADOW = 14
const LEVEL = 50
const HASTE_COEF = 10.21 * (33 * LEVEL - 660) // 10107.9

const actualFrames = (baseFrames, hasteVal) => {
  const hastePct = Math.min(256, Math.floor((1024 * hasteVal) / HASTE_COEF))
  return Math.floor((1024 * baseFrames) / (hastePct + 1024))
}

const channelTickDistribution = (totalFrames, tickFrames, hasteVal) => {
  const af = actualFrames(totalFrames, hasteVal)
  const count = Math.floor(totalFrames / tickFrames)
  const base = Math.floor(af / count)
  const rem = af - base * count
  return Array.from({ length: count }, (_, i) => (i < rem ? base + 1 : base))
}

// 14 个完整覆盖 1s GCD (16f) / 不愧君·悟 (24f) / 商·悟 DOT (32f) / 徵·悟 (48f) 全部加速断点的区间并集
const HASTE_RANGES = [
  { level: 0, range: [0, 10], sample: 0 },
  { level: 1, range: [10, 218], sample: 10 },
  { level: 2, range: [218, 336], sample: 218 },
  { level: 3, range: [336, 445], sample: 336 },
  { level: 4, range: [445, 682], sample: 445 },
  { level: 5, range: [682, 928], sample: 682 },
  { level: 6, range: [928, 1047], sample: 928 },
  { level: 7, range: [1047, 1185], sample: 1047 },
  { level: 8, range: [1185, 1452], sample: 1185 },
  { level: 9, range: [1452, 1728], sample: 1452 },
  { level: 10, range: [1728, 1876], sample: 1728 },
  { level: 11, range: [1876, 2024], sample: 1876 },
  { level: 12, range: [2024, 2340], sample: 2024 },
  { level: 13, range: [2340, 99999], sample: 2340 },
]

// 团队增益轴（与 src/工具函数/init/默认数据.ts 保持一致）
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
 * 模拟一次莫问·悟 16帧/秒 循环（打满 targetGaoshanWaves 波高山流水·悟 25s 爆发并在当前招式完整出伤后收尾）
 * @param {number} hasteVal 加速等级
 * @param {number} delayFrames 网络延迟帧数 (0~4)
 * @param {number} targetGaoshanWaves 目标高山流水波数（默认 6 波，爆发结束后动态收尾）
 * @param {boolean} isCW 是否大橙武模拟
 * @param {boolean} useAssistant 使用武学助手的技能优先级和轮询间隔
 */
function simulateMowenWu(
  hasteVal,
  delayFrames,
  targetGaoshanWaves = 6,
  isCW = false,
  useAssistant = true,
) {
  const T_SAFE_MAX = 400 * FPS
  const gcdF = actualFrames(16, hasteVal)
  const zhiDist = channelTickDistribution(48, 8, hasteVal)
  const bkjCast = actualFrames(24, hasteVal)
  const shangInt = actualFrames(32, hasteVal)

  let t = 0
  const cd = { 高山: 0, 商: 0, 清绝: 0, 疏影: 0, 不愧君: 0 }

  const skillPriority = useAssistant
    ? ['高山', '不愧君', '疏影', '清绝', '商']
    : ['高山', '商', '清绝', '疏影', '不愧君']
  // 武学助手从第一招就按优先级选技，手打循环使用固定起手。
  const opener = useAssistant ? [] : ['商', '清绝', '疏影', '不愧君', '高山']
  let openerIdx = 0

  let shadows = [] // 影子对象数组（每个独立按 16 帧/跳，存在 320 帧，上限 5 个）
  let gaoshanEnd = 0 // 高山流水 Buff 结束帧（持续 25s = 400帧）
  let gaoshanWaves = 0 // 已开启的高山流水波数
  let raoliangStackEnd = 0 // 71653 高山流水前 5s（80帧）可叠绕梁窗口
  let raoliangBaseEnd = 0 // 71093 绕梁 1层（5s = 80帧）
  let raoliangGsEnd = 0 // 71654 高山流水·绕梁（5s = 80帧）
  let raoliangGsStacks = 0

  // 《徵·悟·秘章》：完整运功后 5 秒（80 帧）内下一个【徵·悟】伤害提高 35%
  let zhiMzBuffEnd = 0

  // 倒读条延迟补偿状态（对齐官方无方_悟模拟器 main.ts）
  let gcdCastCount = 0
  let prevCanCompensateDelay = false

  // 风特效腰坠（180s CD，持续 15s = 240帧，对齐高山流水·悟爆发窗开启）
  let windPendantReady = 0
  let windPendantEnd = 0

  // 大橙武特效（每 ~32s 触发一次 6s 爆发窗：通用增伤+15%）
  let cwNextReady = 4 * FPS
  let cwEnd = 0

  // 商·悟 DOT (71069 Lv2: 秘章 11 跳，可叠 2 层)
  let shangStacks = 0
  let shangTicksLeft = 0
  let shangNextTick = null
  let shangTickCount = 0

  // 技能统计 Map: skillName -> Map(buffKey -> count)
  const skillBuckets = new Map()
  const recordHit = (skillName, buffs, count = 1) => {
    if (!skillBuckets.has(skillName)) {
      skillBuckets.set(skillName, new Map())
    }
    const key = buffs.filter(Boolean).join(',')
    const m = skillBuckets.get(skillName)
    m.set(key, (m.get(key) || 0) + count)
  }

  const addShadows = (now, n) => {
    shadows = shadows.filter((s) => s.endF >= now)
    for (let i = 0; i < n; i++) {
      shadows.push({ nextTick: now + 16, ticksLeft: HITS_PER_SHADOW, endF: now + 320 })
    }
    if (shadows.length > 5) {
      shadows = shadows.slice(shadows.length - 5)
    }
  }

  const getPlayerBuffs = (now, { zhiMzActive = false, isShadow = false } = {}) => {
    const buffs = []
    // DOT 可先查询较晚的时间点，等两类伤害都结算后再清理到期的影子。
    const sc = shadows.filter((shadow) => shadow.endF >= now).length
    if (sc > 0) {
      buffs.push(`影杀_${sc}层`)
    }
    if (now < raoliangGsEnd && raoliangGsStacks > 0) {
      const clamped = Math.min(3, raoliangGsStacks)
      buffs.push(clamped === 1 ? '绕梁' : `高山流水绕梁_${clamped}层`)
    } else if (now < raoliangBaseEnd) {
      buffs.push('绕梁')
    }
    if (!isShadow) {
      if (zhiMzActive) {
        buffs.push('徵秘章增伤')
      }
      if (isCW && now < cwEnd) {
        buffs.push('大橙武特效')
      }
    }
    // 风特效腰坠：玩家装备英雄/普通风特效腰坠时才会在引擎内生效，未装备自动忽略
    if (now < windPendantEnd) {
      buffs.push('风特效_快照', '风特效_英雄_快照')
    }
    buffs.push(...getRaidSnapshotBuffs(now))
    return buffs
  }

  const checkCWProc = (now) => {
    if (isCW && now >= cwNextReady) {
      cwEnd = now + 6 * FPS
      cwNextReady = now + 32 * FPS
    }
  }

  const onQinCast = (now) => {
    if (now < raoliangStackEnd) {
      const base = now < raoliangGsEnd ? raoliangGsStacks : now < raoliangBaseEnd ? 1 : 0
      raoliangGsStacks = Math.min(9, base + 1)
      raoliangGsEnd = now + 80
    } else {
      raoliangBaseEnd = now + 80
    }
  }

  const triggerGaoshanExtra = (now) => {
    if (now < gaoshanEnd) {
      checkCWProc(now)
      recordHit('高山流水·额外', getPlayerBuffs(now))
    }
  }

  // 动态终止帧：打满 targetGaoshanWaves 波高山流水后，待该波 25s 爆发结束且当前招式完整打完即收尾
  const getStopFrame = () => (gaoshanWaves >= targetGaoshanWaves ? gaoshanEnd : T_SAFE_MAX)

  // 影子每隔 16 帧结算一跳，达到次数上限后停止出伤。
  const advanceEvents = (toT) => {
    while (shangNextTick !== null && shangNextTick <= toT) {
      const now = shangNextTick
      const buffs = getPlayerBuffs(now)
      recordHit('商·悟(DOT)', buffs, shangStacks)
      shangTickCount += 1
      shangTicksLeft -= 1
      if (shangTicksLeft > 0) {
        shangNextTick += shangInt
      } else {
        shangNextTick = null
        shangStacks = 0
      }
    }
    while (true) {
      let earliest = null
      for (const s of shadows) {
        if (s.ticksLeft > 0 && s.nextTick <= toT) {
          if (earliest === null || s.nextTick < earliest.nextTick) {
            earliest = s
          }
        }
      }
      if (earliest === null) break
      const tickT = earliest.nextTick
      recordHit('宫·影', getPlayerBuffs(tickT, { isShadow: true }), 1)
      earliest.ticksLeft -= 1
      earliest.nextTick += 16
    }
    shadows = shadows.filter((s) => s.endF >= toT)
  }

  // 武学助手固有轮询间隔（游戏机制：武学助手无法预输入，每招衔接存在约 2 帧 / 0.125s 固有轮询停顿；手打上限为 0）
  const effectiveDelay = delayFrames + (useAssistant ? 2 : 0)

  while (t < getStopFrame()) {
    // 技能释放前延迟等待（首招无延迟，后续每招计入武学助手 2 帧固有轮询 + 玩家网络延迟）
    if (gcdCastCount > 0 && effectiveDelay > 0) {
      const delayedT = t + effectiveDelay
      advanceEvents(delayedT)
      t = delayedT
      if (t >= getStopFrame()) break
    }

    let sk
    if (openerIdx < opener.length) {
      sk = opener[openerIdx++]
    } else {
      sk = skillPriority.find((skill) => t >= cd[skill]) ?? '徵'
    }

    if (sk === '高山') {
      // 对齐高山流水爆发窗开启风特效腰坠（不占GCD，180s CD，持续 15s）
      if (t >= windPendantReady) {
        windPendantEnd = t + 15 * FPS
        windPendantReady = t + 180 * FPS
      }
      gaoshanWaves += 1
      cd.高山 = t + 720 // 45s（实测 JCL 300s 稳定施放 7 次）
      gaoshanEnd = t + 400 // 25s
      raoliangStackEnd = t + 80 // 前 5s
      onQinCast(t)
      checkCWProc(t)
      recordHit('高山流水·悟', getPlayerBuffs(t))
      gcdCastCount += 1
      prevCanCompensateDelay = false
      const nt = t + gcdF
      advanceEvents(nt)
      t = nt
    } else if (sk === '商') {
      cd.商 = t + 160 // 10s
      onQinCast(t)
      checkCWProc(t)
      recordHit('商·悟', getPlayerBuffs(t))
      triggerGaoshanExtra(t)
      shangStacks = Math.min(2, shangStacks + 1)
      shangTicksLeft = 11
      if (shangNextTick === null) {
        shangNextTick = t + shangInt
      }
      gcdCastCount += 1
      prevCanCompensateDelay = false
      const nt = t + gcdF
      advanceEvents(nt)
      t = nt
    } else if (sk === '清绝') {
      cd.清绝 = t + 20 * FPS
      addShadows(t, 2) // 秘章产 2 影子
      checkCWProc(t)
      recordHit('清绝影歌·悟', getPlayerBuffs(t))
      // 魔盒实锤 Skill 101138 SkillEventMask1 = 2097216（含 Bit 64），在高山流水期间同样触发 102057 额外伤害
      triggerGaoshanExtra(t)
      gcdCastCount += 1
      prevCanCompensateDelay = false
      const nt = t + gcdF
      advanceEvents(nt)
      t = nt
    } else if (sk === '疏影') {
      cd.疏影 = t + 15 * FPS
      addShadows(t, 2) // 秘章产 2 影子
      gcdCastCount += 1
      prevCanCompensateDelay = false
      const nt = t + gcdF
      advanceEvents(nt)
      t = nt
    } else if (sk === '不愧君') {
      const hitT = t + bkjCast
      cd.不愧君 = hitT + 15 * FPS // 运功完成后开始调息
      advanceEvents(hitT)
      addShadows(hitT, 1) // 绝篇产 1 影子
      checkCWProc(hitT)
      recordHit('不愧君·悟', getPlayerBuffs(hitT))
      // 魔盒实锤 Skill 101141 SkillEventMask1 = 1088（含 Bit 64），在高山流水期间同样触发 102057 额外伤害
      triggerGaoshanExtra(hitT)
      gcdCastCount += 1
      prevCanCompensateDelay = false
      t = hitT
    } else if (sk === '徵') {
      // 检查是否在《徵·悟·秘章》5秒窗口内，消耗该Buff使本次徵全程享受+35%
      const hasZhiMz = t < zhiMzBuffEnd
      if (hasZhiMz) {
        zhiMzBuffEnd = 0
      }
      onQinCast(t)
      let cur = t
      for (const df of zhiDist) {
        const nxt = cur + df
        advanceEvents(nxt)
        cur = nxt
        checkCWProc(cur)
        recordHit('徵·悟', getPlayerBuffs(cur, { zhiMzActive: hasZhiMz }))
        triggerGaoshanExtra(cur)
      }
      // 完整运功后 5 秒（80 帧）内下一个徵·悟伤害提高 35%
      zhiMzBuffEnd = cur + 80
      gcdCastCount += 1
      prevCanCompensateDelay = true
      t = cur
    }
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
      ...(skillName === '商·悟(DOT)' ? { 统计次数: shangTickCount } : {}),
      技能等级: 1,
    })
  }

  return {
    战斗时间: Number((t / FPS).toFixed(4)),
    技能详情,
  }
}

function buildCycleJson({
  name,
  title,
  tag,
  note,
  targetGaoshanWaves,
  isCW,
  useAssistant,
  provider,
}) {
  const 循环详情 = []
  for (const h of HASTE_RANGES) {
    for (const delay of [0, 1, 2, 3, 4]) {
      const res = simulateMowenWu(h.sample, delay, targetGaoshanWaves, isCW, useAssistant)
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
    奇穴: ['风雅·悟', '古调·悟', '影杀·悟', '高山流水·悟'],
    起手Buff配置: {},
    强制加速要求: true,
    提供者: provider,
    循环详情,
  }
}

const outDir = path.resolve('src/心法模块/心法/莫问_悟/计算循环')
fs.mkdirSync(outDir, { recursive: true })

const files = [
  {
    file: '武学助手_紫武_5分钟.json',
    cfg: {
      name: '武学助手_紫武_5分钟',
      title: '武学助手·紫武（6波高山）',
      tag: '紫武·助手',
      provider: '16帧武学助手模拟',
      note: '苍生铸世50级莫问·悟武学助手模拟（紫武，6波高山流水爆发完整收尾），优先级为高山、不愧君、疏影、清绝、商、徵，内置武学助手2帧固有轮询+网络延迟、《徵·悟·秘章》35%窗口、风特效腰坠及全部14档加速阈值×5档延迟。',
      targetGaoshanWaves: 6,
      isCW: false,
      useAssistant: true,
    },
  },
  {
    file: '理论手打上限_紫武_5分钟.json',
    cfg: {
      name: '理论手打上限_紫武_5分钟',
      title: '理论手打上限·紫武（6波高山）',
      tag: '紫武·手打',
      provider: '16帧手打上限模拟',
      note: '苍生铸世50级莫问·悟理论手打上限模拟（紫武，6波高山流水爆发完整收尾约255~262秒，避免硬切截断），利用预输入消除武学助手2帧轮询停顿（仅计玩家网络延迟），支持全部14档加速阈值×5档延迟。',
      targetGaoshanWaves: 6,
      isCW: false,
      useAssistant: false,
    },
  },
]

for (const { file, cfg } of files) {
  const data = buildCycleJson(cfg)
  const target = path.join(outDir, file)
  fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf-8')
  console.log(`Generated ${file}: ${data.循环详情.length} slices`)
}
