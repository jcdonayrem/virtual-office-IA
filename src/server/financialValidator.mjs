
/**
 * Deterministic financial calculations.
 * Pure functions only: no AI, network, database or side effects.
 * Rates are represented as decimals: 24% = 0.24.
 */

function requireFiniteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number.`)
  }
}

function requirePositiveNumber(value, name) {
  requireFiniteNumber(value, name)

  if (value <= 0) {
    throw new RangeError(`${name} must be greater than zero.`)
  }
}

/**
 * Calculate gross profit, COGS and gross margin.
 */
export function calculateGrossProfit({ sales, grossMargin }) {
  requirePositiveNumber(sales, 'sales')
  requireFiniteNumber(grossMargin, 'grossMargin')

  const grossProfit = sales * grossMargin
  const cogs = sales - grossProfit

  return {
    sales,
    grossMargin,
    grossProfit,
    cogs,
  }
}

/**
 * Calculate gross profit and gross margin from sales and COGS.
 */
export function calculateGrossMargin({ sales, cogs }) {
  requirePositiveNumber(sales, 'sales')
  requireFiniteNumber(cogs, 'cogs')

  const grossProfit = sales - cogs
  const grossMargin = grossProfit / sales

  return {
    sales,
    cogs,
    grossProfit,
    grossMargin,
  }
}

/**
 * Calculate absolute and relative variation.
 * Relative variation uses previous as the denominator.
 */
export function calculateVariation({ previous, current }) {
  requireFiniteNumber(previous, 'previous')
  requireFiniteNumber(current, 'current')

  if (previous === 0) {
    throw new RangeError('previous must not be zero.')
  }

  const absoluteChange = current - previous

  return {
    absoluteChange,
    relativeChange: absoluteChange / Math.abs(previous),
  }
}

/**
 * Calculate a margin change in percentage points.
 * Rates must be decimals: 0.24 represents 24%.
 */
export function calculatePercentagePointChange({ previousRate, currentRate }) {
  requireFiniteNumber(previousRate, 'previousRate')
  requireFiniteNumber(currentRate, 'currentRate')

  return {
    percentagePointChange: (currentRate - previousRate) * 100,
  }
}

/**
 * Project sales using a growth rate represented as a decimal.
 */
export function projectSales({ currentSales, growthRate }) {
  requirePositiveNumber(currentSales, 'currentSales')
  requireFiniteNumber(growthRate, 'growthRate')

  return {
    currentSales,
    growthRate,
    projectedSales: currentSales * (1 + growthRate),
  }
}

/**
 * Calculate the gross margin required to reach a target gross profit.
 */
export function calculateRequiredGrossMargin({ sales, targetGrossProfit }) {
  requirePositiveNumber(sales, 'sales')
  requireFiniteNumber(targetGrossProfit, 'targetGrossProfit')

  return {
    sales,
    targetGrossProfit,
    requiredGrossMargin: targetGrossProfit / sales,
  }
}

/**
 * Build a complete gross margin scenario from supplied financial data.
 * All rates are decimals: 30% = 0.30.
 */
export function calculateGrossMarginScenario({
  sales,
  historicalGrossMargin,
  currentGrossMargin,
  salesGrowthRate,
}) {
  const historical = calculateGrossProfit({
    sales,
    grossMargin: historicalGrossMargin,
  })

  const current = calculateGrossProfit({
    sales,
    grossMargin: currentGrossMargin,
  })

  const projectedSales = projectSales({
    currentSales: sales,
    growthRate: salesGrowthRate,
  }).projectedSales

  const projectedAtCurrentMargin = calculateGrossProfit({
    sales: projectedSales,
    grossMargin: currentGrossMargin,
  })

  const projectedAtHistoricalMargin = calculateGrossProfit({
    sales: projectedSales,
    grossMargin: historicalGrossMargin,
  })

  const requiredMargin = calculateRequiredGrossMargin({
    sales: projectedSales,
    targetGrossProfit: historical.grossProfit,
  }).requiredGrossMargin

  return {
    historical,
    current,
    projected: {
      sales: projectedSales,
      atCurrentMargin: projectedAtCurrentMargin,
      atHistoricalMargin: projectedAtHistoricalMargin,
    },
    changes: {
      grossMarginPercentagePoints: calculatePercentagePointChange({
        previousRate: historicalGrossMargin,
        currentRate: currentGrossMargin,
      }).percentagePointChange,
      grossProfitHistoricalToCurrent: calculateVariation({
        previous: historical.grossProfit,
        current: current.grossProfit,
      }),
      projectedGrossProfitVsHistorical: calculateVariation({
        previous: historical.grossProfit,
        current: projectedAtCurrentMargin.grossProfit,
      }),
      projectedGrossProfitDifferenceBetweenMargins:
        projectedAtHistoricalMargin.grossProfit -
        projectedAtCurrentMargin.grossProfit,
    },
    requiredMarginToPreserveHistoricalGrossProfit: requiredMargin,
    requiredMarginImprovementPercentagePoints:
      (requiredMargin - currentGrossMargin) * 100,
  }
}
