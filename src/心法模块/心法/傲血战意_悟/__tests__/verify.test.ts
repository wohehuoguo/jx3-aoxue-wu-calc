import 获取当前数据, { 初始化心法数据 } from '@/数据/数据工具/获取当前数据'
import useCycle from '@/hooks/use-cycle'
import 根据装备信息获取基础属性 from '@/功能模块/基础设置/属性录入/配装器/工具函数/根据装备信息获取基础属性'
import { 获取角色需要展示的面板数据 } from '@/功能模块/基础设置/面板信息/工具'
import { 执行秒伤计算 } from '@/计算模块/执行秒伤计算'
import { 格式化技能统计次数, 获取技能统计数据 } from '@/功能模块/计算结果/结果统计/util'
import 默认配装 from '../默认数据/配装'

describe('傲血战意_悟 苍生铸世 50级计算器端到端验证', () => {
  beforeAll(async () => {
    await 初始化心法数据('傲血战意_悟', false)
  })

  const buildState = (装备信息: any, delay = 1, cycleName = '武学助手_紫武') => ({
    data: {
      装备信息,
      当前输出计算目标名称: '54级木桩',
      当前计算循环名称: cycleName,
      当前奇穴信息: ['骠骑·悟', '骁武·悟', '南征·悟', '力破万钧·悟'],
      当前秘籍信息: {},
      增益数据: { 阵眼: '', 小吃: [], 团队增益: [] },
      增益启用: false,
      自定义循环列表: [],
      网络延迟: delay,
      特殊配置: {},
      团队增益轴: {},
    },
  })

  test('1. 默认1280英雄四件套+水特效枪配装校验（武学助手 vs 理论手打上限）', () => {
    const 装备信息 = 根据装备信息获取基础属性(默认配装 as any)
    const 面板 = 获取角色需要展示的面板数据({
      装备信息,
      当前奇穴信息: ['骠骑·悟', '骁武·悟', '南征·悟', '力破万钧·悟'],
      增益数据: { 阵眼: '', 小吃: [], 团队增益: [] },
      增益启用: false,
      显示增益后面板: false,
    })

    const resAuto = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(装备信息, 1, '武学助手_紫武'),
    )
    const resManual = 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: true }, () =>
      buildState(装备信息, 1, '理论手打上限_紫武'),
    )

    console.log('=== 默认傲血·悟毕业参考套（54级木桩 1帧）===', {
      装分: 装备信息.装备基础属性.装分,
      加速等级: 面板.加速等级,
      战斗时间: resAuto.秒伤计算时间,
      武学助手: resAuto.秒伤,
      理论手打上限: resManual.秒伤,
    })

    expect(装备信息.装备基础属性.装分).toBeGreaterThan(23000)
    expect(resAuto.秒伤).toBeGreaterThan(30000)
    expect(resManual.秒伤).toBeGreaterThan(resAuto.秒伤)

    // 校验流血(DOT)合并统计次数（3层合显）小于总伤害段数
    const 统计 = 获取技能统计数据(resAuto, true)
    const 流血 = 统计.find((s) => s.显示名称 === '流血(DOT)')
    expect(流血).toBeDefined()
    expect(Number(格式化技能统计次数(流血!))).toBeLessThan(流血!.技能数量)
  })

  test('2. 全部10档加速阈值（GCD + 南征流血DOT并集）选档与单调性校验', () => {
    const 装备信息 = 根据装备信息获取基础属性(默认配装 as any)
    const expectedRanges: Array<[number, number]> = [
      [0, 10],
      [10, 376],
      [376, 682],
      [682, 780],
      [780, 1215],
      [1215, 1452],
      [1452, 1688],
      [1688, 2202],
      [2202, 2340],
      [2340, 99999],
    ]

    for (const cycleName of ['武学助手_紫武', '理论手打上限_紫武']) {
      for (const [min, max] of expectedRanges) {
        const probeEquip = {
          ...装备信息,
          装备基础属性: { ...装备信息.装备基础属性, 加速等级: min },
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
    }

    const tiers = expectedRanges.map(([min]) => min)
    const dpsList = tiers.map((h) => {
      const updated = {
        ...装备信息,
        装备基础属性: { ...装备信息.装备基础属性, 加速等级: h },
      }
      return {
        haste: h,
        dps: 执行秒伤计算({ 是否郭氏计算: true, 计算技能详情: false }, () =>
          buildState(updated, 1, '武学助手_紫武'),
        ).秒伤,
      }
    })
    console.log('=== 傲血·悟 10档加速收益（54级木桩 1帧）===', dpsList)
    expect(dpsList[dpsList.length - 1].dps).toBeGreaterThan(dpsList[0].dps)
  })

  test('3. 傲血战意·悟不应包含PC专属天策阵(阵眼)，默认副本阵眼为凌雪阵', () => {
    const 数据 = 获取当前数据() as any
    const 阵眼名称列表 = (数据.阵眼 || []).map((z: any) => z.阵眼名称)
    expect(阵眼名称列表).not.toContain('天策阵(阵眼)')
    expect(阵眼名称列表).toContain('凌雪阵')
    expect(阵眼名称列表).toContain('无界阵')
    const 副本常用 = (数据.默认数据.增益快捷设置数据 || []).find(
      (x: any) => x.快捷名称 === '副本常用',
    )
    expect(副本常用?.阵眼).toBe('凌雪阵')
  })
})
