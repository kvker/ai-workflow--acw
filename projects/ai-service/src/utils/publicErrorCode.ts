const PUBLIC_ERROR_CODE_ZH: Readonly<Record<string, string>> = Object.freeze({
  AGENT_FORK_TARGET_UNAVAILABLE: '无法定位会话派生目标',
  AGENT_RUNTIME_ERROR: '智能体运行异常',
  AGENT_SESSION_ARCHIVED: '会话已归档',
  AGENT_SESSION_WORKSPACE_INVALIDATED: '会话所属工作区已重建',
  AGENT_TURN_FAILED: '智能体处理失败',
  AGENT_TURN_INTERRUPTED: '智能体处理已中断',
  BUSINESS_SERVICE_ERROR: '业务服务异常',
  CHAT_CONFIG_MISSING: 'Chat 服务未配置',
  CHAT_REQUEST_FAILED: 'Chat 请求失败',
  CHAT_REQUEST_TIMEOUT: 'Chat 请求超时',
  CHAT_RESPONSE_INVALID: 'Chat 响应无效',
  INVALID_CHAT_REQUEST: 'Chat 请求参数无效',
  INTENT_CONFIG_MISSING: '意图判断服务未配置',
  INTENT_INPUT_INVALID: '意图判断参数无效',
  INTENT_REQUEST_FAILED: '意图判断请求失败',
  INTENT_REQUEST_TIMEOUT: '意图判断请求超时',
  INTENT_RESPONSE_INVALID: '意图判断响应无效',
  INTENT_INPUT_TOO_LARGE: '意图判断输入超过长度上限',
  INTENT_CONTEXT_EXCEEDED: '意图判断输入超过模型上下文上限',
  INTENT_JUDGE_STRATEGY_INVALID: '意图判断策略无效',
  INTENT_BUDGET_INVALID: '意图判断预算配置无效',
  PREPROCESS_CONFIG_INVALID: '物料预处理配置无效',
  PREPROCESS_FORMAT_REQUIRED: '物料预处理缺少输出格式',
  PREPROCESS_INPUT_TOO_LARGE: '物料预处理输入超过长度上限',
  PREPROCESS_OUTPUT_INVALID: '物料预处理输出无效',
  PREPROCESS_OUTPUT_TOO_LARGE: '物料预处理输出超过长度上限',
  PREPROCESS_PRESERVE_INVALID: '物料预处理保留字段无效',
  WORKSPACE_DELETE_ACTIVE_AGENT: '工作区仍有运行中的智能体操作',
  WORKSPACE_DELETE_BOUND: '绑定工作区不允许删除',
  WORKSPACE_DELETE_IN_PROGRESS: '工作区正在删除',
  WORKSPACE_DELETE_NOT_GIT: '工作区目录不是 Git 仓库，拒绝删除',
  WORKSPACE_DELETE_PATH_INVALID: '工作区删除路径无效',
  WORKSPACE_RESET_BOUND: '绑定工作区不允许重建',
  WORKSPACE_RESET_ACTIVE_AGENT: '工作区仍有运行中的智能体操作',
  WORKSPACE_RESET_IDENTITY_MISMATCH: '工作区重建代次与目标不一致',
  WORKSPACE_RESET_IN_PROGRESS: '工作区正在重建',
  WORKSPACE_RESET_PATH_INVALID: '工作区重建路径无效',
  WORKSPACE_RESET_RECEIPT_INVALID: '工作区重建回执无效',
  WORKSPACE_RESET_TOKEN_REQUIRED: '工作区重建代次不能为空',
});

export function resolvePublicErrorCodeZh(code: unknown): string | undefined {
  return typeof code === 'string' && Object.hasOwn(PUBLIC_ERROR_CODE_ZH, code)
    ? PUBLIC_ERROR_CODE_ZH[code]
    : undefined;
}

export { PUBLIC_ERROR_CODE_ZH };
