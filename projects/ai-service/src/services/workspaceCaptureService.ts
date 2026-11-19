/**
 * 工作区采集/守护是可选的外部能力。
 * 通用运行时只保留显式接口，默认不执行任何采集动作；需要采集时由调用方插件实现。
 */
type CaptureState = 'skipped';

async function captureWorkspace(_workspacePath: string): Promise<CaptureState> {
  return 'skipped';
}

async function releaseWorkspaceCapture(_workspacePath: string): Promise<CaptureState> {
  return 'skipped';
}

export {
  captureWorkspace,
  releaseWorkspaceCapture,
};
