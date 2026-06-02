/**
 * 幂等性工具：生成唯一单号
 */

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const randomStr = (len) => {
  let result = '';
  for (let i = 0; i < len; i++) {
    result += CHARS.charAt(Math.floor(Math.random() * CHARS.length));
  }
  return result;
};

/**
 * 生成支付单号
 * 格式: EZ_${timestamp}_${rand6}
 * @returns {string}
 */
const generateOutTradeNo = () => {
  return `EZ_${Date.now()}_${randomStr(6)}`;
};

/**
 * 生成退款单号
 * 格式: RF_${timestamp}_${rand6}
 * @returns {string}
 */
const generateRefundNo = () => {
  return `RF_${Date.now()}_${randomStr(6)}`;
};

module.exports = { generateOutTradeNo, generateRefundNo };
