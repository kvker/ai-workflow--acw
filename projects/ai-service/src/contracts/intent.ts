export type IntentQuestionType = 'predicate' | 'choice' | 'score';

export interface IntentChoiceOption {
  value: string;
  description?: string;
}

export interface IntentScoreLevel {
  label: string;
  description?: string;
}

export interface IntentPredicateQuestion {
  type: 'predicate';
  name: string;
  instructions: string | Record<string, unknown>;
  criteria?: { true: string; false: string };
}

export interface IntentChoiceQuestion {
  type: 'choice';
  name: string;
  instructions: string | Record<string, unknown>;
  choices: IntentChoiceOption[];
}

export interface IntentScoreQuestion {
  type: 'score';
  name: string;
  instructions: string | Record<string, unknown>;
  levels: IntentScoreLevel[];
}

export type IntentQuestion = IntentPredicateQuestion | IntentChoiceQuestion | IntentScoreQuestion;

export interface IntentJudgeRequest {
  /** 调用方自定义的判断类型，仅用于日志与排查，不参与模型请求。 */
  kind?: string;
  /** 要判断的内容：字符串、JSON 对象或消息数组。 */
  input: unknown;
  questions: IntentQuestion[];
  /** 覆盖 INTENT_MODEL；不传时使用服务配置。 */
  model?: string;
  /** 覆盖 INTENT_TIMEOUT_MS。 */
  timeoutMs?: number;
}

export interface IntentAnswerProbability {
  value: string | number;
  label?: string;
  probability: number;
}

export interface IntentAnswer {
  type: IntentQuestionType;
  name?: string;
  probability?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: IntentAnswerProbability[];
  legend?: Record<string, string>;
}

export interface IntentJudgeResult {
  model: string;
  answers: IntentAnswer[];
  usage?: unknown;
}

export type IntentPreprocessMode = 'none' | 'auto' | 'always';

/** auto=按预算自动选择判定通道；jev=强制 Jev；chat=强制 chat judge。 */
export type IntentJudgeStrategy = 'auto' | 'jev' | 'chat';

export interface IntentPreprocessFormat {
  /** 业务方提供的 JSON Schema 子集；AI Service 只做通用结构校验，不解释业务语义。 */
  schema: Record<string, unknown>;
  name?: string;
  version?: string;
}

export interface IntentPreprocessRequest {
  /** none=只用 Jev；auto=按预算路由 Jev/chat judge；always=先用 Chat 压缩再交给 Jev。默认 auto。 */
  mode?: IntentPreprocessMode;
  /** 压缩输出格式。auto/always 必须提供。 */
  format?: IntentPreprocessFormat;
  /** 原样保留到最终判断物料的 JSON Pointer，例如 /counts、/facts/blocking。 */
  preserve?: string[];
  /** 覆盖 INTENT_INPUT_TOKEN_BUDGET。 */
  maxInputTokens?: number;
  /** 覆盖预处理 Chat 模型。 */
  model?: string;
  /** 覆盖预处理 Chat 超时。 */
  timeoutMs?: number;
  /** 覆盖预处理 Chat 最大输出 token。 */
  maxOutputTokens?: number;
}

export interface IntentPreprocessResult {
  applied: boolean;
  reason: 'disabled' | 'within_budget' | 'over_budget' | 'forced';
  model?: string;
  usage?: unknown;
  schemaHash?: string;
  preparedTokens?: number;
  /** 本次判定的 token 预算来源，便于排查预算漂移。 */
  budget?: number;
  preservedPaths?: string[];
  /** 实际交给 Jev 的物料；便于调用方审计和缓存。 */
  prepared?: unknown;
}

export interface IntentAnalyzeRequest extends IntentJudgeRequest {
  preprocess?: IntentPreprocessRequest;
  /** 覆盖 INTENT_JUDGE_STRATEGY；默认 auto。 */
  judge?: IntentJudgeStrategy;
}

export interface IntentAnalyzeResult extends IntentJudgeResult {
  preprocess: IntentPreprocessResult;
  /** 实际执行的判定通道，便于调用方按来源区分阈值与排查。 */
  judge?: 'jev' | 'chat';
}
