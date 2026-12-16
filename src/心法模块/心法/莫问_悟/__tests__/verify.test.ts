import 获取当前数据, { 初始化心法数据 } from '@/数据/数据工具/获取当前数据'
import { 附魔列表 } from '@/数据/附魔'
import useCycle from '@/hooks/use-cycle'
import 根据装备信息获取基础属性 from '@/功能模块/基础设置/属性录入/配装器/工具函数/根据装备信息获取基础属性'
import { 获取角色需要展示的面板数据 } from '@/功能模块/基础设置/面板信息/工具'
import { 执行秒伤计算 } from '@/计算模块/执行秒伤计算'
import { 格式化技能统计次数, 获取技能统计数据 } from '@/功能模块/计算结果/结果统计/util'
import { 自身属性系数 } from '@/数据/常量'
import 默认配装 from '../默认数据/配装'

describe('莫问_悟 苍生铸世 50级计算器端到端验证', () => {
  beforeAll(async () => {
    await 初始化心法数据('莫问_悟', false)
  })

  const buildState = (装备信息: any, delay = 1) => ({
    data: {
      装备信息,
      当前输出计算目标名称: '54级木桩',
      当前计算循环名称: '武学助手_紫武_5分钟',
      当前奇穴信息: ['风雅·悟', '古调·悟', '影杀·悟', '高山流水·悟'],
      当前秘籍信息: {},
      增益数据: { 阵眼: '', 小吃: [], 团队增益: [] },
      增益启用: false,
      自定义循环列表: [],
      网络延迟: delay,
      特殊配置: {},
      团队增益轴: {},
    },
  })

  test('1. 默认4精简+镜湖归雁YX毕业配装校验（助手 vs 理论手打上限）', () => {
    const 装备信息 = 根据装备信息获取基础属性(默认配装 as any)
    const 面板 = 获取角色需要展示的面板数据({
      装备信息,
      当前奇穴信息: ['风雅·悟', '古调·悟', '影杀·悟', '高山流水·悟'],
      增益数据: { 阵眼: '', 小吃: [], 团队增益: [] },
      增益启用: false,
      显示增益后面板: false,
    })

    expect(装备信息.装备基础属性.装分).toBe(24481)
    expect(面板.加速等级).toBe(1478)

    const resAuto = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(装备信息, 1),
    )
    const resManual = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () => ({
      data: {
        ...buildState(装备信息, 1).data,
        当前计算循环名称: '理论手打上限_紫武_5分钟',
      },
    }))

    console.log('=== 默认4精简YX毕业套（1478速 54级木桩 5分钟 1帧）===', {
      装分: 装备信息.装备基础属性.装分,
      加速等级: 面板.加速等级,
      武学助手: resAuto.秒伤,
      理论手打上限: resManual.秒伤,
    })

    expect(resAuto.秒伤).toBe(56793)
    expect(resManual.秒伤).toBeGreaterThan(resAuto.秒伤 + 2000)
  })

  test('2. 全部14档加速阈值（含336/1047/1876）两套循环选档校验与DPS校验', () => {
    const 装备信息 = 根据装备信息获取基础属性(默认配装 as any)
    const expectedRanges: Array<[number, number]> = [
      [0, 10],
      [10, 218],
      [218, 336],
      [336, 445],
      [445, 682],
      [682, 928],
      [928, 1047],
      [1047, 1185],
      [1185, 1452],
      [1452, 1728],
      [1728, 1876],
      [1876, 2024],
      [2024, 2340],
      [2340, 99999],
    ]
    const cycleNames = ['武学助手_紫武_5分钟', '理论手打上限_紫武_5分钟']

    for (const cycleName of cycleNames) {
      for (const [min, max] of expectedRanges) {
        const probeEquip = {
          ...装备信息,
          装备基础属性: {
            ...装备信息.装备基础属性,
            加速等级: min,
          },
        }
        const { 计算循环详情 } = useCycle({
          使用内存数据: false,
          覆盖数据: {
            装备信息: probeEquip,
            当前计算循环名称: cycleName,
            网络延迟: 1,
          },
        })
        expect(计算循环详情?.循环加速值范围).toEqual([min, max])
      }
      // 显式校验 336/1047/1876 边界前后不会误落入上一档
      for (const [prevMin, boundary, nextMax] of [
        [218, 336, 445],
        [928, 1047, 1185],
        [1728, 1876, 2024],
      ]) {
        const below = useCycle({
          使用内存数据: false,
          覆盖数据: {
            装备信息: {
              ...装备信息,
              装备基础属性: { ...装备信息.装备基础属性, 加速等级: boundary - 1 },
            },
            当前计算循环名称: cycleName,
            网络延迟: 1,
          },
        })
        const at = useCycle({
          使用内存数据: false,
          覆盖数据: {
            装备信息: {
              ...装备信息,
              装备基础属性: { ...装备信息.装备基础属性, 加速等级: boundary },
            },
            当前计算循环名称: cycleName,
            网络延迟: 1,
          },
        })
        expect(below.计算循环详情?.循环加速值范围).toEqual([prevMin, boundary])
        expect(at.计算循环详情?.循环加速值范围).toEqual([boundary, nextMax])
      }
    }

    const tiers = expectedRanges.map(([min]) => min)
    const results: Array<{ haste: number; dps: number }> = []

    for (const h of tiers) {
      const updated = {
        ...装备信息,
        装备基础属性: {
          ...装备信息.装备基础属性,
          加速等级: h,
        },
      }
      const r = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: false }, () =>
        buildState(updated, 1),
      )
      results.push({ haste: h, dps: r.秒伤 })
    }

    console.log('=== 14档加速收益校验（54级木桩 5分钟 低延迟1帧）===', results)

    for (let i = 1; i < results.length; i++) {
      expect(results[i].dps).toBeGreaterThanOrEqual(results[i - 1].dps)
    }
    expect(results[results.length - 1].dps).toBeGreaterThan(results[0].dps)
  })

  test('3. 24249装分1段加速（含悬空叶+枯松绝壁+全英雄大附魔）54级木桩回归校验', () => {
    const baseEquip = 根据装备信息获取基础属性(默认配装 as any)
    const build2Equip = {
      ...baseEquip,
      装备基础属性: {
        ...baseEquip.装备基础属性,
        根骨: 1840,
        基础攻击: 10034 - Math.floor((1840 * 737) / 1024) - Math.floor(17 * 0.19) - 90,
        会心等级:
          Math.round(0.4186 * 自身属性系数.会心) -
          Math.floor(1840 * 0.25) -
          Math.floor((1840 * 31) / 1024),
        会心效果等级: Math.round((1.7945 - 1.75) * 自身属性系数.会效),
        破防等级: Math.round(0.2533 * 自身属性系数.破防) - 90 - Math.floor(17 * 0.06),
        无双等级: Math.round(0.8507 * 自身属性系数.无双),
        加速等级: 90,
      },
      装备增益: {
        大附魔_伤帽: 2,
        大附魔_伤衣: 2,
        大附魔_伤腰: 2,
        大附魔_伤腕: 2,
        大附魔_伤鞋: 2,
        特效_40791: 4,
        风特效腰坠: 36,
      },
    }
    const r0 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(build2Equip, 0),
    )
    const r1 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(build2Equip, 1),
    )
    const r2 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(build2Equip, 2),
    )
    console.log('=== 24249装分 1段加速 54级木桩 5分钟 ===', {
      理论0延迟: r0.秒伤,
      低延迟1帧: r1.秒伤,
      中延迟2帧: r2.秒伤,
    })
    expect(r1.秒伤).toBeGreaterThan(48000)
  })

  test('4. 悬空叶(特效_40791)判定应计入心法主属性额外会心，破防3252<会心3283时不误翻边', () => {
    const baseEquip = 根据装备信息获取基础属性(默认配装 as any)
    // 复现用户面板：根骨 1660，最终展示会心 3283（含心法额外会心 50 点），破防 3234(+72) vs 3252(+90)
    // 修复前：判定时漏掉 50 点心法额外会心（按 3233 算），导致破防+90(3252) 误判 >3233 而比 破防+72(3234) 低
    const buildNearBoundary = (overcomeVal: number) => ({
      ...baseEquip,
      装备基础属性: {
        ...baseEquip.装备基础属性,
        根骨: 1660,
        基础攻击: 8600,
        会心等级: 3283 - Math.floor(1660 * 0.25) - Math.floor((1660 * 31) / 1024),
        会心效果等级: 200,
        破防等级: overcomeVal,
        无双等级: 6400,
        加速等级: 90,
      },
      装备增益: {
        大附魔_伤衣: 2,
        大附魔_伤腰: 2,
        大附魔_伤腕: 2,
        大附魔_伤鞋: 2,
        特效_40791: 4,
      },
    })
    const dps72 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: false }, () =>
      buildState(buildNearBoundary(3234), 1),
    ).秒伤
    const dps90 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: false }, () =>
      buildState(buildNearBoundary(3252), 1),
    ).秒伤
    expect(dps90).toBeGreaterThan(dps72)
  })

  test('5. 455与727速样本配装按六波高山计算技能次数', () => {
    const 数据 = 获取当前数据()
    const byPos = (p: string) => (数据.装备数据 as any)[p] || []
    const enc = (p: string, s: string) =>
      附魔列表.find((e: any) => (e.附魔支持部位 || []).includes(p) && e.附魔效果简写 === s)?.id
    const findItem = (pos: string, name: string, lv: number) =>
      byPos(pos).find((x: any) => x.装备名称 === name && x.装备品级 === lv)

    const eqSang = 根据装备信息获取基础属性({
      装备列表: (
        [
          ['帽子', byPos('帽子').find((x: any) => x.id === 114855), enc('帽子', '攻击+72'), 6],
          ['衣服', byPos('衣服').find((x: any) => x.id === 112354), undefined, 6],
          ['腰带', byPos('腰带').find((x: any) => x.id === 112258), enc('腰带', '体质+36'), 6],
          ['护腕', findItem('护腕', '清尘雨', 1280), enc('护腕', '无双+90'), 6],
          ['下装', findItem('下装', '冥关孤渡·绝骨下裳', 1110), enc('下装', '根骨+72'), 6],
          ['鞋子', byPos('鞋子').find((x: any) => x.id === 114861), enc('鞋子', '攻击+72'), 6],
          ['项链', byPos('项链').find((x: any) => x.id === 51481), undefined, 6],
          ['腰坠', byPos('腰坠').find((x: any) => x.id === 51365), enc('腰坠', '体质+72'), 8],
          ['戒指', findItem('戒指', '烟笼春', 1280), enc('戒指', '攻击+72'), 6],
          ['戒指', findItem('戒指', '贯昴指环', 1200), enc('戒指', '攻击+72'), 6],
          ['暗器', byPos('暗器').find((x: any) => x.id === 48009), enc('暗器', '根骨+90'), 6],
          ['武器', findItem('武器', '执舆琴', 1110), undefined, 6],
        ] as Array<[string, any, number | undefined, number]>
      ).map(([pos, item, e, ref], i) => ({
        id: item.id,
        装备部位: pos,
        装备部位索引: `_${i + 1}`,
        当前精炼等级: ref,
        镶嵌孔数组: (item.镶嵌孔数组 || []).map((h: any) => ({
          镶嵌类型: h.镶嵌类型,
          镶嵌宝石等级: 7,
        })),
        附魔: e,
      })),
      五彩石: '彩·星见·灭气·激流(伍)',
      装备增益: { 大附魔_伤帽: 2, 大附魔_伤腰: 2, 大附魔_伤腕: 2 },
    } as any)

    const 样本配装 = {
      ...eqSang,
      装备基础属性: { ...eqSang.装备基础属性, 加速等级: 455 },
    }
    const res1 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(样本配装, 1),
    )
    expect(res1.秒伤).toBeGreaterThanOrEqual(48500)
    expect(res1.秒伤).toBeLessThanOrEqual(51500)
    expect(res1.秒伤计算时间).toBe(259.125)
    const 找技能 = (名称: string) => res1.计算结果技能列表.find((s) => s.技能名称 === 名称)
    expect(找技能('高山流水·悟')?.技能数量).toBe(6)
    expect(找技能('不愧君·悟')?.技能数量).toBe(15)
    expect(找技能('宫·影')?.技能数量).toBe(948)
    expect(找技能('宫·影')?.技能总输出).toBeGreaterThan(0)

    const res727 = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState({ ...样本配装, 装备基础属性: { ...样本配装.装备基础属性, 加速等级: 727 } }, 1),
    )
    expect(res727.秒伤计算时间).toBe(257.9375)
    expect(res727.秒伤).toBe(50193)
    const 统计 = 获取技能统计数据(res727, true)
    const 商DOT = 统计.find((技能) => 技能.显示名称 === '商(DOT)')
    expect(商DOT?.技能数量).toBe(270)
    expect(格式化技能统计次数(商DOT!)).toBe(139)
    expect(统计.filter((技能) => 技能.显示名称?.startsWith('高山流水'))).toMatchObject([
      { 显示名称: '高山流水·悟', 技能数量: 234 },
    ])
    expect(统计.find((技能) => 技能.技能名称 === '商·悟')?.技能数量).toBe(21)
  })

  test('6. 莫问·悟不应包含PC专属莫问阵(阵眼)，默认副本阵眼为易筋阵', () => {
    const 数据 = 获取当前数据() as any
    const 阵眼名称列表 = (数据.阵眼 || []).map((z: any) => z.阵眼名称)
    expect(阵眼名称列表).not.toContain('莫问阵(阵眼)')
    expect(阵眼名称列表).toContain('莫问阵')
    expect(阵眼名称列表).toContain('易筋阵')
    expect(阵眼名称列表).toContain('无界阵')
    const 副本常用 = (数据.默认数据.增益快捷设置数据 || []).find(
      (x: any) => x.快捷名称 === '副本常用',
    )
    expect(副本常用?.阵眼).toBe('易筋阵')
  })
})
