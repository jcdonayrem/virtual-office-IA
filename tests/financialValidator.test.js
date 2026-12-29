
import { describe, expect, it } from 'vitest'

import {
  calculateGrossProfit,
  calculateGrossMargin,
  calculateVariation,
  calculatePercentagePointChange,
  projectSales,
  calculateRequiredGrossMargin,
} from '../src/server/financialValidator.mjs'

describe('Financial validator', () => {
  it('calculates gross profit and COGS from sales and margin', () => {
    expect(calculateGrossProfit({
      sales: 500000,
      grossMargin: 0.24,
    })).toEqual({
      sales: 500000,
      grossMargin: 0.24,
      grossProfit: 120000,
      cogs: 380000,
    })
  })

  it('calculates gross margin from sales and COGS', () => {
    expect(calculateGrossMargin({
      sales: 500000,
      cogs: 380000,
    })).toEqual({
      sales: 500000,
      cogs: 380000,
      grossProfit: 120000,
      grossMargin: 0.24,
    })
  })

  it('calculates historical and current gross profit variation', () => {
    expect(calculateVariation({
      previous: 150000,
      current: 120000,
    })).toEqual({
      absoluteChange: -30000,
      relativeChange: -0.2,
    })
  })

  it('distinguishes percentage points from relative variation', () => {
    expect(calculatePercentagePointChange({
      previousRate: 0.30,
      currentRate: 0.24,
    })).toEqual({
      percentagePointChange: -6,
    })
  })

  it('projects sales using the specified growth rate', () => {
    expect(projectSales({
      currentSales: 500000,
      growthRate: 0.15,
    })).toEqual({
      currentSales: 500000,
      growthRate: 0.15,
      projectedSales: 575000,
    })
  })

  it('calculates projected gross profit at the current margin', () => {
    expect(calculateGrossProfit({
      sales: 575000,
      grossMargin: 0.24,
    })).toEqual({
      sales: 575000,
      grossMargin: 0.24,
      grossProfit: 138000,
      cogs: 437000,
    })
  })

  it('calculates projected gross profit at the historical margin', () => {
    expect(calculateGrossProfit({
      sales: 575000,
      grossMargin: 0.30,
    })).toEqual({
      sales: 575000,
      grossMargin: 0.30,
      grossProfit: 172500,
      cogs: 402500,
    })
  })

  it('calculates the required margin to preserve historical gross profit', () => {
    const result = calculateRequiredGrossMargin({
      sales: 575000,
      targetGrossProfit: 150000,
    })

    expect(result.sales).toBe(575000)
    expect(result.targetGrossProfit).toBe(150000)
    expect(result.requiredGrossMargin).toBeCloseTo(0.2608695652, 10)
  })

  it('rejects zero sales', () => {
    expect(() => calculateGrossProfit({
      sales: 0,
      grossMargin: 0.24,
    })).toThrow(RangeError)
  })

  it('rejects non-finite financial values', () => {
    expect(() => calculateGrossProfit({
      sales: 500000,
      grossMargin: NaN,
    })).toThrow(TypeError)
  })

  it('rejects variation when the previous value is zero', () => {
    expect(() => calculateVariation({
      previous: 0,
      current: 100,
    })).toThrow(RangeError)
  })
})

describe('Integrated gross margin scenario', () => {
  it('calculates historical, current and projected results consistently', async () => {
    const { calculateGrossMarginScenario } = await import(
      '../src/server/financialValidator.mjs'
    )

    const result = calculateGrossMarginScenario({
      sales: 500000,
      historicalGrossMargin: 0.30,
      currentGrossMargin: 0.24,
      salesGrowthRate: 0.15,
    })

    expect(result.historical.grossProfit).toBe(150000)
    expect(result.historical.cogs).toBe(350000)

    expect(result.current.grossProfit).toBe(120000)
    expect(result.current.cogs).toBe(380000)

    expect(result.projected.sales).toBe(575000)
    expect(result.projected.atCurrentMargin.grossProfit).toBe(138000)
    expect(result.projected.atCurrentMargin.cogs).toBe(437000)

    expect(result.projected.atHistoricalMargin.grossProfit).toBe(172500)

    expect(result.changes.grossMarginPercentagePoints).toBe(-6)
    expect(result.changes.grossProfitHistoricalToCurrent.relativeChange).toBe(-0.2)

    expect(result.changes.projectedGrossProfitVsHistorical.absoluteChange).toBe(-12000)
    expect(result.changes.projectedGrossProfitDifferenceBetweenMargins).toBe(34500)

    expect(result.requiredMarginToPreserveHistoricalGrossProfit).toBeCloseTo(0.2608695652, 10)
    expect(result.requiredMarginImprovementPercentagePoints).toBeCloseTo(2.08695652, 7)
  })
})
