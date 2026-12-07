'use strict';
// Existing settlement formulas, shared with permission-filtered responses.
const FINANCE_COLUMNS=require('../permission-catalog.json').financeColumns.map(key=>({key}));
module.exports=function(store){const STORES=[store];function getStoreFinance(){return store._finance||{};}
function calcFinanceValue(storeIdx, rowId, colKey) {
  const fin = getStoreFinance(storeIdx);
  if (!fin) return 0;
  
  const v = (r, c) => {
    const val = parseFloat((fin[r] && fin[r][c]) || 0);
    return isNaN(val) ? 0 : val;
  };
  
  // 获取门店面积
  const store = STORES[storeIdx];
  const area = store ? parseFloat(store['门店面积']) : 0;
  const hasArea = area && area > 0;
  
  switch (rowId) {
    case 'initProfit':
      return v('initQuote', colKey) - v('initCost', colKey);
    case 'changeProfit':
      return v('changeQuote', colKey) - v('changeCost', colKey);
    case 'finalQuote':
      return v('initQuote', colKey) + v('changeQuote', colKey);
    case 'finalPay':
      return v('initCost', colKey) + v('changeCost', colKey) - v('commissionAmount', colKey);
    case 'finalProfit':
      return calcFinanceValue(storeIdx, 'finalQuote', colKey) - calcFinanceValue(storeIdx, 'finalPay', colKey);
    case 'unpaid': {
      const unpaid = calcFinanceValue(storeIdx, 'finalPay', colKey) - v('firstPay', colKey) - v('secondPay', colKey);
      return Math.abs(unpaid) < 0.005 ? 0 : unpaid;
    }
    case 'unitQuotePrice':
      // 报价平米单价 = 对应列的最终对外报价金额 / 门店面积
      if (!hasArea) return 0;
      if (colKey === '工程硬装') {
        return calcFinanceValue(storeIdx, 'finalQuote', '工程硬装') / area;
      } else if (colKey === '工程类费用小计') {
        return calcRowSubtotal(storeIdx, 'finalQuote') / area;
      } else if (colKey === '整体筹建费用总计') {
        return calcRowTotal(storeIdx, 'finalQuote') / area;
      }
      return 0;
    case 'unitCostPrice':
      // 成本平米单价 = 对应列的最终应支付结算金额 / 门店面积
      if (!hasArea) return 0;
      if (colKey === '工程硬装') {
        return calcFinanceValue(storeIdx, 'finalPay', '工程硬装') / area;
      } else if (colKey === '工程类费用小计') {
        return calcRowSubtotal(storeIdx, 'finalPay') / area;
      } else if (colKey === '整体筹建费用总计') {
        return calcRowTotal(storeIdx, 'finalPay') / area;
      }
      return 0;
    case 'grossMargin':
      // 毛利率 = 最终利润 / 最终对外报价金额
      // 工程类费用小计列：用本列（小计）的最终利润 ÷ 本列（小计）的最终对外报价金额
      if (colKey === '工程类费用小计') {
        const sq = calcRowSubtotal(storeIdx, 'finalQuote');
        const sp = calcRowSubtotal(storeIdx, 'finalProfit');
        if (!sq || sq <= 0) return 0;
        return sp / sq;
      }
      // 整体筹建费用总计列：用本列（总计）的最终利润 ÷ 本列（总计）的最终对外报价金额
      if (colKey === '整体筹建费用总计') {
        const tq = calcRowTotal(storeIdx, 'finalQuote');
        const tp = calcRowTotal(storeIdx, 'finalProfit');
        if (!tq || tq <= 0) return 0;
        return tp / tq;
      }
      // 设备费用列也计算毛利率
      if (colKey === '设备费用') {
        const finalQuoteEquip = calcFinanceValue(storeIdx, 'finalQuote', '设备费用');
        const finalProfitEquip = calcFinanceValue(storeIdx, 'finalProfit', '设备费用');
        if (!finalQuoteEquip || finalQuoteEquip <= 0) return 0;
        return finalProfitEquip / finalQuoteEquip;
      }
      // 10个工程类费用列：各列单独计算
      const finalQuoteTotal = calcFinanceValue(storeIdx, 'finalQuote', colKey);
      const finalProfitTotal = calcFinanceValue(storeIdx, 'finalProfit', colKey);
      if (!finalQuoteTotal || finalQuoteTotal <= 0) return 0;
      return finalProfitTotal / finalQuoteTotal;
    default:
      return v(rowId, colKey);
  }
}

// 计算某行的工程类费用小计
function calcRowSubtotal(storeIdx, rowId) {
  // 毛利率行：工程类费用小计利润 ÷ 工程类费用小计报价
  if (rowId === 'grossMargin') {
    const sq = calcRowSubtotal(storeIdx, 'finalQuote');
    const sp = calcRowSubtotal(storeIdx, 'finalProfit');
    if (!sq || sq <= 0) return 0;
    return sp / sq;
  }
  // 最终利润行：工程类费用小计利润（工程类小计报价 - 工程类小计支付）
  if (rowId === 'finalProfit') {
    return calcRowSubtotal(storeIdx, 'finalQuote') - calcRowSubtotal(storeIdx, 'finalPay');
  }
  // 报价平米单价：工程类费用小计的最终对外报价金额 ÷ 门店面积
  if (rowId === 'unitQuotePrice') {
    const store = STORES[storeIdx];
    const area = parseFloat(store['门店面积']) || 0;
    if (!area) return 0;
    return calcRowSubtotal(storeIdx, 'finalQuote') / area;
  }
  // 成本平米单价：工程类费用小计的最终应支付结算金额 ÷ 门店面积
  if (rowId === 'unitCostPrice') {
    const store = STORES[storeIdx];
    const area = parseFloat(store['门店面积']) || 0;
    if (!area) return 0;
    return calcRowSubtotal(storeIdx, 'finalPay') / area;
  }
  let sum = 0;
  FINANCE_COLUMNS.forEach(col => {
    sum += calcFinanceValue(storeIdx, rowId, col.key);
  });
  return sum;
}

// 计算某行的整体筹建费用总计
function calcRowTotal(storeIdx, rowId) {
  // 毛利率行特殊处理：整体利润 ÷ 整体报价
  if (rowId === 'grossMargin') {
    const tq = calcRowTotal(storeIdx, 'finalQuote');
    const tp = calcRowTotal(storeIdx, 'finalProfit');
    if (!tq || tq <= 0) return 0;
    return tp / tq;
  }
  // 最终利润行：不重复累加，直接返回整体利润
  if (rowId === 'finalProfit') {
    return calcRowTotal(storeIdx, 'finalQuote') - calcRowTotal(storeIdx, 'finalPay');
  }
  // 报价平米单价：整体筹建费用总计的最终对外报价金额 ÷ 门店面积
  if (rowId === 'unitQuotePrice') {
    const store = STORES[storeIdx];
    const area = parseFloat(store['门店面积']) || 0;
    if (!area) return 0;
    return calcRowTotal(storeIdx, 'finalQuote') / area;
  }
  // 成本平米单价：整体筹建费用总计的最终应支付结算金额 ÷ 门店面积
  if (rowId === 'unitCostPrice') {
    const store = STORES[storeIdx];
    const area = parseFloat(store['门店面积']) || 0;
    if (!area) return 0;
    return calcRowTotal(storeIdx, 'finalPay') / area;
  }
  return calcRowSubtotal(storeIdx, rowId) + calcFinanceValue(storeIdx, rowId, '设备费用');
}

// 计算单列结算状态
function calcColumnStatus(storeIdx, colKey) {
  const fin = getStoreFinance(storeIdx);
  if (!fin) return '';
  
  const v = (r, c) => {
    const val = parseFloat((fin[r] && fin[r][c]) || 0);
    return isNaN(val) ? 0 : val;
  };
  
  const finalPay = calcFinanceValue(storeIdx, 'finalPay', colKey);
  const unpaid = calcFinanceValue(storeIdx, 'unpaid', colKey);
  
  // 对小计/总计列，汇总各列的支付金额
  let firstPay = v('firstPay', colKey);
  let secondPay = v('secondPay', colKey);
  
  if (colKey === '工程类费用小计') {
    firstPay = 0;
    secondPay = 0;
    FINANCE_COLUMNS.forEach(col => {
      firstPay += v('firstPay', col.key);
      secondPay += v('secondPay', col.key);
    });
  } else if (colKey === '整体筹建费用总计') {
    firstPay = 0;
    secondPay = 0;
    FINANCE_COLUMNS.forEach(col => {
      firstPay += v('firstPay', col.key);
      secondPay += v('secondPay', col.key);
    });
    firstPay += v('firstPay', '设备费用');
    secondPay += v('secondPay', '设备费用');
  }
  
  if (finalPay > 0 && firstPay === 0 && secondPay === 0) return '报价阶段';
  if (firstPay > 0 && !(Math.abs(unpaid) < 0.01)) return '已付首款';
  if (finalPay > 0 && Math.abs(unpaid) < 0.01) return '已结算完成';
  return '';
}

// 计算门店总结算状态
function calcStoreTotalStatus(storeIdx) {
  const fin = getStoreFinance(storeIdx);
  if (!fin) return '';
  
  const v = (r, c) => {
    const val = parseFloat((fin[r] && fin[r][c]) || 0);
    return isNaN(val) ? 0 : val;
  };
  
  // 检查是否有初始报价
  let hasInitQuote = false;
  FINANCE_COLUMNS.forEach(col => {
    if (v('initQuote', col.key) > 0) hasInitQuote = true;
  });
  
  // 检查是否有首次支付
  let hasFirstPay = false;
  FINANCE_COLUMNS.forEach(col => {
    if (v('firstPay', col.key) > 0) hasFirstPay = true;
  });
  
  // 检查是否所有未支付金额都为0
  let allUnpaidZero = true;
  FINANCE_COLUMNS.forEach(col => {
    if (!(Math.abs(calcFinanceValue(storeIdx, 'unpaid', col.key)) < 0.01)) allUnpaidZero = false;
  });
  
  // 检查是否有最终应支付
  let hasFinalPay = false;
  FINANCE_COLUMNS.forEach(col => {
    if (calcFinanceValue(storeIdx, 'finalPay', col.key) > 0) hasFinalPay = true;
  });
  
  if (hasInitQuote && !hasFirstPay) return '报价阶段';
  if (hasFirstPay && !allUnpaidZero) return '已支付部分款项';
  if (hasFinalPay && allUnpaidZero) return '已结算完成';
  return '';
}


return {value:(row,col)=>col==='工程类费用小计'?calcRowSubtotal(0,row):col==='整体筹建费用总计'?calcRowTotal(0,row):calcFinanceValue(0,row,col),status:()=>calcStoreTotalStatus(0)};
};
