/**
 * File Name: url-helper.js
 * Logic: Unified URL conversion to R2 CDN.
 * Version: v 4.0.0
 * Description: Resolves all relative and cloud:// paths to R2 public CDN URLs.
 */
const { getR2Url } = require('./r2-adapter');

/**
 * 核心转换逻辑：将任何路径转换为 CDN 地址
 *
 * DELETE_FILES 环境变量控制服务来源：
 *   false (默认) — cloud:// 路径解析为 TCB CDN URL（ICP 合规，文件保留在 TCB）
 *   true          — cloud:// 路径解析为 R2 CDN URL（备案域名就绪后启用）
 *
 * 相对路径（已迁移的老数据）始终解析为 R2 URL。
 */
function resolveToR2(path) {
    if (!path || typeof path !== 'string') return path;
    if (path.startsWith('http')) return path;

    const deleteFiles = process.env.DELETE_FILES === 'true';

    // DELETE_FILES=false + cloud:// → 从 TCB 提供服务（ICP 合规）
    if (!deleteFiles && path.startsWith('cloud://')) {
        const match = path.match(/^cloud:\/\/[^.]+\.([^/]+)\/(.+)$/);
        if (match) return `https://${match[1]}.tcb.qcloud.la/${match[2]}`;
    }

    let relativePath = path;
    if (path.startsWith('cloud://')) {
        const match = path.match(/^cloud:\/\/[^\/]+\/(.+)$/);
        if (match && match[1]) {
            relativePath = match[1];
        } else {
            relativePath = path.split('/').slice(2).join('/');
        }
    }

    return getR2Url(relativePath);
}

const convertCloudUrls = async (cloud, data, keyPaths = 'thumbnailUrl') => {
    if (!data) return data;
    const isArray = Array.isArray(data);
    const list = isArray ? data : [data];
    const paths = Array.isArray(keyPaths) ? keyPaths : [keyPaths];

    if (list.length === 0) return data;

    list.forEach((item) => {
        paths.forEach(path => {
            const keys = path.split('.');
            let val = item;
            let parent = null;
            let lastKey = null;

            for (let i = 0; i < keys.length; i++) {
                parent = val;
                lastKey = keys[i];
                val = val ? val[lastKey] : null;
            }

            if (val && typeof val === 'string') {
                if (!val.startsWith('http') && !val.startsWith('cloud://')) {
                    parent[lastKey + '_origin'] = val;   // 保留原始相对路径，供前端 retry 使用
                }
                parent[lastKey] = resolveToR2(val);
            }
        });
    });

    return isArray ? list : list[0];
};

module.exports = { convertCloudUrls, resolveToR2 };
