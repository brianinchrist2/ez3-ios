/**
 * File: utils/wechat-api.js
 * WeChat Open Platform API helpers.
 * Uses cloud.openapi for TCB-native calls; axios for non-openapi endpoints.
 */
const axios = require('axios');
const crypto = require('crypto');
const { cloud } = require('./db');

// In-memory token cache keyed by appId
const _tokenCache = {};

// `https` module is unavailable in Cloudflare Workers. The env flag is set by worker.js
// (process.env.NO_HTTPS_AGENT === '1') so we skip the agent there. On Tencent CloudRun
// (Express path) the agent stays enabled to handle internal proxies with self-signed certs.
let httpsAgent = undefined;
if (process.env.NO_HTTPS_AGENT !== '1') {
  // Lazy-load https only outside Workers — top-level require would crash Workers bundling.
  const https = require('https');
  httpsAgent = new https.Agent({ rejectUnauthorized: false });
}

/**
 * Fetch or return cached access_token.
 * Expires 200s before the real expiry to avoid races.
 */
async function _getAccessToken(appId, appSecret, _axios) {
  const now = Date.now();
  const cached = _tokenCache[appId];
  if (cached && cached.expiresAt > now) return cached.token;

  // Use stable_token endpoint — designed for multi-instance CloudRun containers.
  // The regular /cgi-bin/token invalidates all other instances' tokens ("not latest" error).
  // stable_token returns a shared token valid across all instances when force_refresh=false.
  const http = _axios || axios;
  const res = await http.post(
    'https://api.weixin.qq.com/cgi-bin/stable_token',
    { grant_type: 'client_credential', appid: appId, secret: appSecret, force_refresh: false },
    {
      httpsAgent,
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0',
        'Referer': 'https://servicewechat.com/'
      }
    }
  );
  const { access_token, expires_in } = res.data;
  _tokenCache[appId] = { token: access_token, expiresAt: now + (expires_in - 200) * 1000 };
  return access_token;
}

/**
 * Public wrapper for fetching Mini Program access_token.
 */
async function getAccessToken(appId = process.env.WX_APPID, appSecret = process.env.WX_APPSECRET, _axios) {
  if (!appId || !appSecret) {
    throw new Error('Missing WX_APPID or WX_APPSECRET');
  }
  return _getAccessToken(appId, appSecret, _axios);
}

/**
 * Generate an unlimited WeChat Mini-Program QR code (wxacode).
 *
 * @param {{ scene: string, page: string, envVersion?: string }} params
 * @param {{ appId?: string, appSecret?: string, _axios?: object }} opts
 *   appId/appSecret default to process.env.WX_APPID / WX_APPSECRET.
 *   _axios is an injection point for testing.
 * @returns {Promise<{ success: boolean, base64?: string, errMsg?: string }>}
 */
async function getWxaCode(params, opts = {}) {
  const appId     = opts.appId     || process.env.WX_APPID;
  const appSecret = opts.appSecret || process.env.WX_APPSECRET;
  const http      = opts._axios    || axios;

  try {
    const token = await _getAccessToken(appId, appSecret, http);

    const response = await http.post(
      `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${token}`,
      {
        scene:       params.scene,
        page:        params.page,
        check_path:  false,
        env_version: params.envVersion || 'release'
      },
      {
        httpsAgent,
        responseType: 'arraybuffer',
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0',
          'Referer': 'https://servicewechat.com/'
        }
      }
    );

    const buffer = Buffer.isBuffer(response.data)
      ? response.data
      : Buffer.from(response.data);

    return { success: true, base64: buffer.toString('base64') };
  } catch (e) {
    console.error('[wechat-api] getWxaCode error:', e.message);
    return { success: false, errMsg: e.message };
  }
}

/**
 * Retrieve phone number using the code from getPhoneNumber button.
 * Uses WeChat Cloud Hosting SafeLink proxy (开放接口服务).
 * Access token is injected automatically by the platform.
 * IMPORTANT: https://api.weixin.qq.com/wxa/business/getuserphonenumber must be in
 * TCB cloud hosting URL whitelist (微信云托管控制台 - 服务管理 - 云调用 - 微信令牌).
 *
 * @param {string} code - The code from bindgetphonenumber event
 * @returns {Promise<{ success: boolean, phoneNumber?: string, errMsg?: string }>}
 */
/**
 * Retrieve phone number using the code from getPhoneNumber button.
 * Uses WeChat Cloud Hosting SafeLink proxy via internal HTTP.
 * This is the official recommended way (微信令牌/云调用).
 *
 * @param {string} code - The code from bindgetphonenumber event
 * @returns {Promise<{ success: boolean, phoneNumber?: string, errMsg?: string }>}
 */
async function getPhoneNumber(code) {
  try {
    // 官方文档要求：
    // 1. 使用内网 HTTP 请求，云托管 Sidecar 网关会自动拦截并转为安全的 HTTPS。
    // 2. 不要带 access_token，网关会自动注入。
    // 3. 不使用自定义 httpsAgent。
    // 4. 控制台白名单必须仅配置路径：/wxa/business/getuserphonenumber
    const response = await axios.post(
      'http://api.weixin.qq.com/wxa/business/getuserphonenumber',
      { code },
      { 
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0',
          'Referer': 'https://servicewechat.com/'
        },
        timeout: 10000 
      }
    );

    const { errcode, errmsg, phone_info } = response.data;
    if (errcode === 0 && phone_info) {
      console.log('[wechat-api] Phone number retrieved via internal HTTP proxy successfully');
      return { success: true, phoneNumber: phone_info.purePhoneNumber };
    }

    console.error('[wechat-api] WeChat API error:', { errcode, errmsg });
    return { success: false, errMsg: errmsg || `WeChat Error Code: ${errcode}` };
  } catch (e) {
    const status = e.response ? e.response.status : 'no response';
    const responseData = e.response ? e.response.data : {};
    const responseDataStr = JSON.stringify(responseData);

    console.error(`[wechat-api] getPhoneNumber exception: status=${status}, data=${responseDataStr}, message=${e.message}`);
    
    if (status === 502) {
      return { success: false, errMsg: '云托管 SafeLink 拦截(502)，请检查白名单是否仅配置了路径' };
    }
    
    return { success: false, errMsg: e.message };
  }
}

// ── 微信支付 v3 直连商户（普通商户，绕开 sidecar）───────────────────────────

function _genNonce() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * 构造 v3 Authorization 请求头（RSA-SHA256 商户私钥签名）
 * 签名串：{METHOD}\n{urlPath}\n{timestamp}\n{nonce}\n{body}\n
 */
function _buildV3AuthHeader(method, urlPath, bodyStr) {
  const mchId      = process.env.WXPAY_MCH_ID;
  const serialNo   = process.env.WXPAY_SERIAL_NO;
  const privateKey = process.env.WXPAY_PRIVATE_KEY;
  if (!mchId || !serialNo || !privateKey) {
    throw new Error('[wx-pay] 缺少 WXPAY_MCH_ID / WXPAY_SERIAL_NO / WXPAY_PRIVATE_KEY');
  }
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce     = _genNonce();
  const message   = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${bodyStr}\n`;
  const signer    = crypto.createSign('RSA-SHA256');
  signer.update(message, 'utf8');
  const signature = signer.sign(privateKey, 'base64');
  return `WECHATPAY2-SHA256-RSA2048 mchid="${mchId}",nonce_str="${nonce}",timestamp="${timestamp}",serial_no="${serialNo}",signature="${signature}"`;
}

/**
 * 构造 JSAPI 二次签名参数（wx.requestPayment 所需）
 * 签名串：{appId}\n{timeStamp}\n{nonceStr}\n{package}\n
 */
function _buildJsapiPayParams(prepayId) {
  const appId      = process.env.WX_APPID;
  const privateKey = process.env.WXPAY_PRIVATE_KEY;
  const timestamp  = Math.floor(Date.now() / 1000).toString();
  const nonce      = _genNonce();
  const pkg        = `prepay_id=${prepayId}`;
  const message    = `${appId}\n${timestamp}\n${nonce}\n${pkg}\n`;
  const signer     = crypto.createSign('RSA-SHA256');
  signer.update(message, 'utf8');
  const paySign = signer.sign(privateKey, 'base64');
  return { appId, timeStamp: timestamp, nonceStr: nonce, package: pkg, signType: 'RSA', paySign };
}

/**
 * 验证微信支付 v3 回调签名（使用微信支付公钥 WXPAY_WX_PUBLIC_KEY）
 * 验签串：{timestamp}\n{nonce}\n{rawBody}\n
 */
function verifyV3CallbackSignature(timestamp, nonce, rawBody, signature) {
  const wxPublicKey = process.env.WXPAY_WX_PUBLIC_KEY;
  if (!wxPublicKey) {
    console.warn('[wx-pay] WXPAY_WX_PUBLIC_KEY 未配置，跳过验签');
    return true;
  }
  try {
    const message  = `${timestamp}\n${nonce}\n${rawBody}\n`;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(message, 'utf8');
    return verifier.verify(wxPublicKey, signature, 'base64');
  } catch (e) {
    console.error('[wx-pay] 验签异常:', e.message);
    return false;
  }
}

/**
 * 解密微信支付 v3 回调 resource（AEAD_AES_256_GCM，使用 WXPAY_API_V3_KEY）
 * @returns {Object} 解密后的 transaction JSON
 */
function decryptV3Resource({ ciphertext, nonce, associated_data }) {
  const apiV3Key = process.env.WXPAY_API_V3_KEY;
  if (!apiV3Key) throw new Error('[wx-pay] 缺少 WXPAY_API_V3_KEY');
  const key       = Buffer.from(apiV3Key, 'utf8');
  const cipherBuf = Buffer.from(ciphertext, 'base64');
  const authTag   = cipherBuf.slice(cipherBuf.length - 16);
  const data      = cipherBuf.slice(0, cipherBuf.length - 16);
  const decipher  = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(authTag);
  if (associated_data) decipher.setAAD(Buffer.from(associated_data, 'utf8'));
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

/**
 * 预签约（委托代扣/扣费服务） — 微信支付 v3 直连商户
 * POST /v3/papay/scheduled-deduct-sign/contracts/pre-entrust-sign/mini-program
 *
 * @param {Object} params
 * @param {string} params.templateId          - 微信侧模板 ID（即 plan_id）
 * @param {string} params.outContractCode     - 商户协议号
 * @param {string} params.openid              - 用户 openid
 * @param {string} params.contractNotifyUrl   - 签约回调地址
 */
async function preEntrustSign({ templateId, outContractCode, openid, contractNotifyUrl }) {
  const urlPath = '/v3/papay/scheduled-deduct-sign/contracts/pre-entrust-sign/mini-program';
  const body = {
    appid: process.env.WX_APPID,
    plan_id: templateId,
    out_contract_code: outContractCode,
    openid,
    contract_notify_url: contractNotifyUrl || process.env.WXPAY_ENTRUST_NOTIFY_URL
  };
  const bodyStr = JSON.stringify(body);
  const authHeader = _buildV3AuthHeader('POST', urlPath, bodyStr);

  try {
    const res = await axios.post(`https://api.mch.weixin.qq.com${urlPath}`, body, {
      httpsAgent,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': authHeader
      }
    });

    const data = res.data;
    // 透传微信响应的跳转参数，前端直接使用
    return {
      preEntrustwebId: data.pre_entrustweb_id,
      redirectAppid:   data.redirect_appid,
      redirectPath:    data.redirect_path
    };
  } catch (e) {
    const errorData = e.response ? JSON.stringify(e.response.data) : e.message;
    console.error(`[wechat-api] preEntrustSign error: ${errorData}`);
    throw new Error(`微信预签约失败: ${errorData}`);
  }
}

/**
 * 申请扣款（委托代扣/扣费服务） — 微信支付 v3 直连商户
 * POST /v3/papay/transactions/apply
 *
 * @param {Object} params
 * @param {string} params.contractId   - 微信侧协议号
 * @param {string} params.outTradeNo   - 商户单号
 * @param {string} params.description  - 商品描述
 * @param {number} params.amount       - 金额（分）
 */
async function applyEntrustDeduction({ contractId, outTradeNo, description, amount }) {
  const urlPath = '/v3/papay/transactions/apply';
  const payload = {
    appid: process.env.WX_APPID,
    mchid: process.env.WXPAY_MCH_ID,
    description,
    out_trade_no: outTradeNo,
    notify_url: process.env.WXPAY_NOTIFY_URL, // 复用支付通知地址
    amount: { total: amount, currency: 'CNY' },
    contract_id: contractId
  };
  const bodyStr = JSON.stringify(payload);
  const authHeader = _buildV3AuthHeader('POST', urlPath, bodyStr);

  try {
    const res = await axios.post(`https://api.mch.weixin.qq.com${urlPath}`, payload, {
      httpsAgent,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Authorization': authHeader
      }
    });
    return { success: true, ...res.data };
  } catch (e) {
    const errorData = e.response ? JSON.stringify(e.response.data) : e.message;
    console.error(`[wechat-api] applyEntrustDeduction error: ${errorData}`);
    throw new Error(`微信扣款失败: ${errorData}`);
  }
}

/**
 * 统一下单（JSAPI）— 微信支付 v3 直连商户
 * 直接调 https://api.mch.weixin.qq.com/v3/pay/transactions/jsapi
 * 无需 sidecar，无 sub_mch_id，使用 WXPAY_PRIVATE_KEY 做 RSA 签名
 *
 * @param {Object} params
 * @param {string} params.outTradeNo  - 商户单号
 * @param {string} params.openid      - 用户 openid
 * @param {string} params.body        - 商品描述
 * @param {number} params.totalFee    - 金额（分）
 * @returns {Promise<{ payment: Object }>}  payment 直接传给 wx.requestPayment
 */
async function unifiedOrder({ outTradeNo, openid, body, totalFee }) {
  const appId     = process.env.WX_APPID;
  const mchId     = process.env.WXPAY_MCH_ID;
  const notifyUrl = process.env.WXPAY_NOTIFY_URL;
  if (!mchId)     throw new Error('[wx-pay] 缺少 WXPAY_MCH_ID');
  if (!appId)     throw new Error('[wx-pay] 缺少 WX_APPID');
  if (!notifyUrl) throw new Error('[wx-pay] 缺少 WXPAY_NOTIFY_URL');

  const urlPath = '/v3/pay/transactions/jsapi';
  const payload = {
    appid:        appId,
    mchid:        mchId,
    description:  body,
    out_trade_no: outTradeNo,
    notify_url:   notifyUrl,
    amount:       { total: totalFee, currency: 'CNY' },
    payer:        { openid }
  };
  const bodyStr    = JSON.stringify(payload);
  const authHeader = _buildV3AuthHeader('POST', urlPath, bodyStr);

  console.log('[wx-pay] v3 unifiedOrder payload:', bodyStr);

  try {
    const response = await axios.post(
      `https://api.mch.weixin.qq.com${urlPath}`,
      payload,
      {
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': authHeader },
        timeout: 10000
      }
    );
    const { prepay_id } = response.data;
    if (!prepay_id) throw new Error('[wx-pay] v3 unifiedOrder 未返回 prepay_id');
    console.log(`[wx-pay] v3 unifiedOrder OK prepay_id=${prepay_id}`);
    return { payment: _buildJsapiPayParams(prepay_id) };
  } catch (e) {
    if (e.response) {
      const d = e.response.data || {};
      console.error('[wx-pay] v3 unifiedOrder 失败:', JSON.stringify(d));
      throw new Error(`[wx-pay] v3 unifiedOrder ${d.code || e.response.status}: ${d.message || '未知错误'}`);
    }
    throw e;
  }
}

/**
 * 关闭订单 — 微信支付 v3 直连商户
 * 用于关闭超时的 pending 订单（下单前清理历史单）。
 *
 * @param {string} outTradeNo
 */
async function closeOrder(outTradeNo) {
  const mchId = process.env.WXPAY_MCH_ID;
  if (!mchId) throw new Error('[wx-pay] 缺少 WXPAY_MCH_ID');

  const urlPath    = `/v3/pay/transactions/out-trade-no/${outTradeNo}/close`;
  const payload    = { mchid: mchId };
  const bodyStr    = JSON.stringify(payload);
  const authHeader = _buildV3AuthHeader('POST', urlPath, bodyStr);

  try {
    await axios.post(
      `https://api.mch.weixin.qq.com${urlPath}`,
      payload,
      {
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': authHeader },
        timeout: 8000,
        validateStatus: s => s < 500
      }
    );
  } catch (e) {
    console.warn(`[wx-pay] v3 closeOrder 异常 outTradeNo=${outTradeNo}: ${e.message}`);
  }
}

module.exports = {
  getWxaCode, getPhoneNumber, getAccessToken,
  unifiedOrder, closeOrder, preEntrustSign, applyEntrustDeduction,
  verifyV3CallbackSignature, decryptV3Resource
};
