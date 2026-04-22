/**
 * 网络请求重试工具
 * 处理数据采集时的网络不稳定问题
 */

/**
 * 带重试的异步函数执行
 * @param {Function} fn - 要执行的异步函数
 * @param {Object} options - 配置选项
 * @returns {Promise} 执行结果
 */
async function retryAsync(fn, options = {}) {
  const {
    maxRetries = 3,
    delayMs = 1000,
    backoff = 2,
    onRetry = null
  } = options;
  
  let lastError;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      if (attempt < maxRetries) {
        const delay = delayMs * Math.pow(backoff, attempt - 1);
        
        if (onRetry) {
          onRetry(attempt, maxRetries, delay, error);
        }
        
        await sleep(delay);
      }
    }
  }
  
  throw lastError;
}

/**
 * 延迟函数
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 批量执行任务（带并发控制）
 * @param {Array} tasks - 任务数组
 * @param {Function} executor - 执行函数
 * @param {Object} options - 配置选项
 */
async function batchExecute(tasks, executor, options = {}) {
  const {
    concurrency = 5,
    delayBetween = 100,
    onProgress = null
  } = options;
  
  const results = [];
  const errors = [];
  
  for (let i = 0; i < tasks.length; i += concurrency) {
    const batch = tasks.slice(i, i + concurrency);
    
    const batchResults = await Promise.allSettled(
      batch.map(task => executor(task))
    );
    
    batchResults.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        results.push(result.value);
      } else {
        errors.push({
          task: batch[idx],
          error: result.reason
        });
      }
    });
    
    if (onProgress) {
      onProgress(i + batch.length, tasks.length);
    }
    
    // 批次间延迟，避免请求过快
    if (i + concurrency < tasks.length) {
      await sleep(delayBetween);
    }
  }
  
  return { results, errors };
}

/**
 * 超时包装器
 */
function withTimeout(promise, timeoutMs) {
  return Promise.race([
    promise,
    new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Timeout')), timeoutMs)
    )
  ]);
}

module.exports = {
  retryAsync,
  sleep,
  batchExecute,
  withTimeout
};
