import React, { useMemo } from 'react'
import { Tag } from 'antd'
import { useAppDispatch, useAppSelector } from '@/hooks'
import useCycle from '@/hooks/use-cycle'
import { 秒伤计算 } from '@/计算模块/计算函数'
import { 计算增益数据中加速值, 获取加速等级分界 } from '@/工具函数/data'
import { 获取实际帧数 } from '@/工具函数/加速阈值'
import { use心法数据 } from '@/心法模块/心法上下文'

export const 加速收益信息 = [
  {
    label: '加速收益',
    list: ['加速收益'],
    tip: '固定当前面板其他属性，展示当前循环各加速阈值档位的理论秒伤与相对当前档位的收益差值，帮助规划加速配装。',
  },
]

function 加速收益() {
  const dispatch = useAppDispatch()
  const { 基础GCD = 1.5, 名称 } = use心法数据()
  const 装备信息 = useAppSelector((state) => state?.data?.装备信息)
  const 增益数据 = useAppSelector((state) => state?.data?.增益数据)
  const 增益启用 = useAppSelector((state) => state?.data?.增益启用)
  const 网络延迟 = useAppSelector((state) => state?.data?.网络延迟)
  const 当前计算结果 = useAppSelector((state) => state?.data?.当前计算结果)
  const { 当前循环信息 } = useCycle()

  const 增益加速值 = 增益启用 ? 计算增益数据中加速值(增益数据) : 0
  const 当前总加速 = (装备信息?.装备基础属性?.加速等级 || 0) + 增益加速值

  const rows = useMemo(() => {
    if (!当前循环信息?.循环详情?.length || !装备信息?.装备基础属性) {
      return []
    }
    // 提取当前循环支持的全部加速档位下限
    const tierMap = new Map<number, { min: number; max: number; label: string }>()
    const gcdBounds = [0, ...获取加速等级分界()]

    当前循环信息.循环详情.forEach((item) => {
      if (item?.循环加速值范围?.length) {
        const min = Number(item.循环加速值范围[0])
        const max = Number(item.循环加速值范围[1] ?? 99999)
        if (!tierMap.has(min)) {
          tierMap.set(min, { min, max, label: `${min}` })
        }
      } else if (item?.循环加速等级 !== undefined) {
        const lv = Number(item.循环加速等级)
        const min = gcdBounds[lv] ?? 0
        const max = gcdBounds[lv + 1] ?? 99999
        if (!tierMap.has(min)) {
          tierMap.set(min, { min, max, label: `${lv}段 (${min})` })
        }
      }
    })

    const sorted = Array.from(tierMap.values()).sort((a, b) => a.min - b.min)
    if (!sorted.length) return []

    const 基准秒伤 = 当前计算结果?.秒伤 || 0
    const computed = sorted.map((tier) => {
      const targetEquipHaste = Math.max(0, tier.min - 增益加速值)
      const res = dispatch(
        秒伤计算({
          是否郭氏计算: true,
          计算技能详情: false,
          更新装备信息: {
            ...装备信息,
            装备基础属性: {
              ...装备信息.装备基础属性,
              加速等级: targetEquipHaste,
            },
          },
        }),
      )
      const dps = res?.秒伤 || 0
      const isCurrent = 当前总加速 >= tier.min && 当前总加速 < tier.max
      const gcdBase = 基础GCD === 1 ? 16 : 24
      const gcdFrames = 获取实际帧数(gcdBase, tier.min)
      const zhiFrames = 名称 === '莫问_悟' ? 获取实际帧数(48, tier.min) : null
      const shangFrames = 名称 === '莫问_悟' ? 获取实际帧数(32, tier.min) : null
      const bleedFrames = 名称 === '傲血战意_悟' ? 获取实际帧数(28, tier.min) : null
      return {
        ...tier,
        dps,
        isCurrent,
        gcdFrames,
        zhiFrames,
        shangFrames,
        bleedFrames,
      }
    })

    const curRow = computed.find((r) => r.isCurrent)
    const baseDps = curRow?.dps || 基准秒伤 || computed[0]?.dps || 1
    const maxDps = Math.max(...computed.map((r) => r.dps), 1)
    const minDps = Math.min(...computed.map((r) => r.dps), 0)
    const span = Math.max(maxDps - minDps, 1)

    return computed.map((r) => {
      const diff = r.dps - baseDps
      const pct = baseDps > 0 ? (diff / baseDps) * 100 : 0
      const hasteNeed = r.min - 当前总加速
      const perPoint = hasteNeed > 0 ? diff / hasteNeed : null
      const barPct = Math.max(12, Math.min(100, 18 + ((r.dps - minDps) / span) * 82))
      return {
        ...r,
        diff,
        pct,
        hasteNeed,
        perPoint,
        barPct,
      }
    })
  }, [
    当前循环信息,
    装备信息,
    增益数据,
    增益启用,
    网络延迟,
    当前计算结果?.秒伤,
    当前总加速,
    增益加速值,
    基础GCD,
    名称,
    dispatch,
  ])

  if (!rows.length) {
    return <div style={{ padding: 16, color: '#888' }}>当前循环暂无多档加速数据</div>
  }

  return (
    <div style={{ padding: '6px 10px', maxHeight: 280, overflowY: 'auto', fontSize: 12 }}>
      <div
        style={{ marginBottom: 6, color: '#666', display: 'flex', justifyContent: 'space-between' }}
      >
        <span>
          当前加速：<b>{当前总加速}</b>（共 {rows.length} 档加速阈值）
        </span>
        <span style={{ color: '#999' }}>注：固定其他属性仅变加速，不含副属性置换损耗</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {rows.map((r) => (
          <div
            key={r.min}
            style={{
              display: 'grid',
              gridTemplateColumns:
                名称 === '莫问_悟' || 名称 === '傲血战意_悟'
                  ? '106px 136px 1fr 86px 105px'
                  : '112px 92px 1fr 90px 105px',
              alignItems: 'center',
              gap: 8,
              padding: '3px 6px',
              borderRadius: 4,
              background: r.isCurrent ? 'rgba(43, 158, 143, 0.14)' : 'rgba(0,0,0,0.02)',
              border: r.isCurrent ? '1px solid rgba(43, 158, 143, 0.45)' : '1px solid transparent',
            }}
          >
            <div style={{ fontWeight: r.isCurrent ? 700 : 500 }}>
              加速 {r.min}
              {r.isCurrent ? (
                <Tag
                  color='cyan'
                  style={{ marginLeft: 4, padding: '0 4px', fontSize: 10, lineHeight: '16px' }}
                >
                  当前
                </Tag>
              ) : null}
            </div>
            <div style={{ color: '#666', fontSize: 11, whiteSpace: 'nowrap' }}>
              {r.zhiFrames
                ? `徵${r.zhiFrames}f / 商${r.shangFrames}f / G${r.gcdFrames}f`
                : r.bleedFrames
                  ? `流血${r.bleedFrames}f / GCD ${r.gcdFrames}f`
                  : `GCD ${r.gcdFrames}f`}
            </div>
            <div
              style={{
                background: 'rgba(0,0,0,0.06)',
                borderRadius: 3,
                height: 14,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${r.barPct}%`,
                  height: '100%',
                  background: r.isCurrent ? '#2B9E8F' : '#69b1ff',
                  transition: 'width 0.25s ease',
                }}
              />
            </div>
            <div
              style={{ textAlign: 'right', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
            >
              {Math.round(r.dps).toLocaleString()}
            </div>
            <div
              style={{
                textAlign: 'right',
                fontVariantNumeric: 'tabular-nums',
                color: r.diff > 0 ? '#389e0d' : r.diff < 0 ? '#cf1322' : '#888',
              }}
            >
              {r.isCurrent
                ? '基准'
                : `${r.diff > 0 ? '+' : ''}${Math.round(r.diff)} (${r.pct > 0 ? '+' : ''}${r.pct.toFixed(2)}%)`}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default 加速收益
