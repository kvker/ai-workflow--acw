const express = require('express') as typeof import('express');
const { listDirectoryInventory } = require('../services/fileInventoryService');
const { executeFileSyncPlan } = require('../services/knowledgeWorkspaceSyncService');
const { prepareKnowledgeRepositoryForRead } = require('../services/knowledgeRepositoryService');
const { prepareRepositories } = require('../services/repositoryService');
const { publishRepositories, publishWorkspace } = require('../services/repositoryPublishService');
const {
  listWorkspaceArtifacts,
  listArtifactInventory,
  readWorkspaceSnapshot,
  parseOverwriteFiles,
  prepareWorkspaceForOpen,
  readWorkspaceArtifactFile,
  readWorkspaceFile,
  writeWorkspaceArtifactFile,
  listDirectArtifactFiles,
  readWorkspaceArtifactPreview,
  resolveRepositoriesBaseDir,
  sanitizeZipFileName,
  storeRawInputZip,
} = require('../services/workspaceArtifactService');
const { captureWorkspace, releaseWorkspaceCapture } = require('../services/workspaceCaptureService') as typeof import('../services/workspaceCaptureService');
const {
  ensureWorkspace,
  getWorkspaceRepositoryUrl,
  inspectWorkspace,
  requireWorkspaceRepositoryUrl,
  resolveWorkspaceLocation,
  syncWorkspace,
} = require('../services/workspaceService');
import type { Request, Router } from 'express';
import type {
  PrepareRepositoriesResponse,
  PublishRepositoriesResponse,
  WorkspaceResponse,
  WorkspaceSyncResponse,
} from '../contracts/index.js';
import type { OpaqueMetadata, WorkspaceDeleteResult, WorkspaceDescriptor } from '../types.js';

const ZIP_BODY_LIMIT = '100mb';
const ARTIFACT_UPLOAD_BODY_LIMIT = '10mb';

interface WorkspaceCaptureResult {
  capture: 'started' | 'running' | 'stopped' | 'skipped';
  workspaceId: string;
}

interface WorkspacesRouterDeps {
  deleteWorkspace?: (input: OpaqueMetadata) => Promise<WorkspaceDeleteResult>;
  startWorkspaceCapture?: (input: { workspaceId: string; workspacePath?: string }) => Promise<WorkspaceCaptureResult>;
  stopWorkspaceCapture?: (input: { workspaceId: string; workspacePath?: string }) => Promise<WorkspaceCaptureResult>;
  resetWorkspace?: (input: OpaqueMetadata) => Promise<WorkspaceDescriptor>;
  workspaceActivity?: <T>(workspaceId: string, operation: () => T | Promise<T>) => Promise<T>;
}

function createWorkspacesRouter(deps: WorkspacesRouterDeps = {}): Router {
  const router = express.Router();
  const withWorkspaceActivity = <T>(req: Request<{ workspaceId: string }>, operation: () => T | Promise<T>): Promise<T> =>
    runWorkspaceActivity(req, operation, deps.workspaceActivity);

  router.post('/:workspaceId/prepare', async (req, res, next) => {
    try {
      res.json(toWorkspaceResponse(await withWorkspaceActivity(req, () => prepareWorkspace(req))));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/sync', async (req, res, next) => {
    try {
      const result = await withWorkspaceActivity(req, () => syncWorkspace({
        workspaceId: req.params.workspaceId,
        branchName: req.query.branchName,
        requirementKey: req.query.requirementKey,
      }));
      const response: WorkspaceSyncResponse = {
        workspace: toWorkspaceResponse(result.workspace),
        sync: result.sync,
      };
      res.json(response);
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/reset', async (req, res, next) => {
    try {
      if (!deps.resetWorkspace) {
        const error = new Error('workspace reset is unavailable.');
        error.statusCode = 503;
        throw error;
      }
      res.json(toWorkspaceResponse(await deps.resetWorkspace({
        workspaceId: req.params.workspaceId,
        branchName: req.query.branchName,
        requirementKey: req.query.requirementKey,
        resetToken: req.query.resetToken,
      })));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/delete', async (req, res, next) => {
    try {
      if (!deps.deleteWorkspace) {
        const error = new Error('workspace delete is unavailable.');
        error.statusCode = 503;
        throw error;
      }
      res.json(await deps.deleteWorkspace({ workspaceId: req.params.workspaceId }));
    } catch (error) {
      next(error);
    }
  });

  // 采集守护生命周期：由调用方按「任务是否在 loop 中」显式启停，避免已结束任务的工作区长期空转。
  router.post('/:workspaceId/capture/start', async (req, res, next) => {
    try {
      res.json(await (deps.startWorkspaceCapture || defaultStartCapture)(captureInput(req)));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/capture/stop', async (req, res, next) => {
    try {
      res.json(await (deps.stopWorkspaceCapture || defaultStopCapture)(captureInput(req)));
    } catch (error) {
      next(error);
    }
  });

  router.get('/:workspaceId/repository', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return {
          repository: {
            branchName: workspace.branchName,
            repositoryUrl: await getWorkspaceRepositoryUrl(workspace.workspacePath),
          },
          workspace: toWorkspaceResponse(workspace),
        };
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/:workspaceId/inspection', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await inspectWorkspace({ workspaceId: req.params.workspaceId });
        const requestedBranch = String(req.query.branchName || '').trim();
        if (requestedBranch && requestedBranch !== workspace.branchName) {
          const error = new Error('Workspace branch does not match requested branch.');
          error.statusCode = 409;
          throw error;
        }
        return {
          workspace: toWorkspaceResponse(workspace),
          repository: {
            branchName: workspace.branchName,
            repositoryUrl: await requireWorkspaceRepositoryUrl(workspace.workspacePath),
          },
          snapshot: await readWorkspaceSnapshot(workspace.workspacePath),
        };
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/:workspaceId/artifacts', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return {
          ...await listWorkspaceArtifacts(workspace.workspacePath),
          workspace: toWorkspaceResponse(workspace),
        };
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/:workspaceId/artifacts/inventory', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return {
          ...await listArtifactInventory(workspace.workspacePath),
          workspace: toWorkspaceResponse(workspace),
        };
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get('/:workspaceId/artifacts/preview', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return readWorkspaceArtifactPreview(workspace.workspacePath, req.query.path);
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/artifacts/read', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return readWorkspaceArtifactFile(workspace.workspacePath, req.body);
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/:workspaceId/artifacts/write',
    express.raw({
      type: ['application/octet-stream'],
      limit: ARTIFACT_UPLOAD_BODY_LIMIT,
    }),
    async (req, res, next) => {
      try {
        const file = await withWorkspaceActivity(req, async () => {
          const workspace = await prepareWorkspace(req);
          return writeWorkspaceArtifactFile(workspace.workspacePath, {
            content: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0),
            overwrite: req.query.overwrite === 'true',
            path: req.query.path,
          });
        });
        res.status(201).json({ file });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post('/:workspaceId/artifacts/direct-files', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return listDirectArtifactFiles(workspace.workspacePath);
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/:workspaceId/raw-input',
    express.raw({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      limit: ZIP_BODY_LIMIT,
    }),
    async (req, res, next) => {
      try {
        const result = await withWorkspaceActivity(req, async () => {
          const workspace = await prepareWorkspace(req);
          return storeRawInputZip({
            fileName: sanitizeZipFileName(req.query.fileName),
            overwriteFiles: parseOverwriteFiles(req.query.overwriteFiles),
            targetDirectory: req.query.targetDirectory,
            workspacePath: workspace.workspacePath,
            zipFile: Buffer.isBuffer(req.body) ? req.body : null,
          });
        });
        const uploaded = result.uploaded.length > 0 || result.overwritten.length > 0;
        res.status(uploaded ? 201 : 200).json({
          status: uploaded ? 'uploaded' : 'skipped',
          ...result,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post('/:workspaceId/open', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return prepareWorkspaceForOpen(workspace.workspacePath);
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/files/inventory', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return listDirectoryInventory(workspace.workspacePath, { roots: req.body?.roots });
      }));
    } catch (error) {
      next(error);
    }
  });

  router.get("/:workspaceId/files/:filePath", async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        return readWorkspaceFile(workspace.workspacePath, String(req.params.filePath || ""));
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/files/sync-from-knowledge', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        const knowledgeRevision = parseOptionalKnowledgeRevision(req.body?.knowledgeRevision);
        return prepareKnowledgeRepositoryForRead(async ({
          repositoryRoot,
          revision,
        }: { repositoryRoot: string; revision: string }) => {
          if (knowledgeRevision && knowledgeRevision !== revision) {
            return { status: 'stale', copied: [], missing: [], revision };
          }
          return {
            ...await executeFileSyncPlan({
              knowledgeRoot: repositoryRoot,
              workspacePath: workspace.workspacePath,
              cleanups: req.body?.cleanups,
              copies: req.body?.copies,
            }),
            revision,
          };
        });
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/repositories/prepare', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        const result = await prepareRepositories({
          baseDir: resolveRepositoriesBaseDir(workspace.workspacePath),
          mode: req.body?.mode,
          repositories: req.body?.repositories,
        });
        const response: PrepareRepositoriesResponse = {
          ...result,
          workspace: toWorkspaceResponse(workspace),
        };
        return response;
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/repositories/publish', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        const result = await publishRepositories({
          baseDir: resolveRepositoriesBaseDir(workspace.workspacePath),
          commitMessage: req.body?.commitMessage,
          repositories: req.body?.repositories,
        });
        const response: PublishRepositoriesResponse = {
          ...result,
          workspace: toWorkspaceResponse(workspace),
        };
        return response;
      }));
    } catch (error) {
      next(error);
    }
  });

  router.post('/:workspaceId/publish-workspace', async (req, res, next) => {
    try {
      res.json(await withWorkspaceActivity(req, async () => {
        const workspace = await prepareWorkspace(req);
        const result = await publishWorkspace({
          workspacePath: workspace.workspacePath,
          branchName: String(req.query.branchName || '').trim(),
          commitMessage: req.body?.commitMessage,
        });
        return {
          ...result,
          workspace: toWorkspaceResponse(workspace),
        };
      }));
    } catch (error) {
      next(error);
    }
  });

function captureInput(req: Request<{ workspaceId: string }>): { workspaceId: string; workspacePath?: string } {
  const workspaceId = String(req.params.workspaceId ?? '');
  if (!workspaceId.trim()) {
    const error = new Error('workspaceId is required.');
    error.statusCode = 400;
    throw error;
  }
  const workspacePath = typeof req.query.workspacePath === 'string' && req.query.workspacePath.trim()
    ? req.query.workspacePath.trim()
    : undefined;
  return workspacePath ? { workspaceId, workspacePath } : { workspaceId };
}

async function defaultStartCapture(input: { workspaceId: string; workspacePath?: string }): Promise<WorkspaceCaptureResult> {
  const location = await resolveWorkspaceLocation(input);
  return { capture: await captureWorkspace(location.workspacePath), workspaceId: input.workspaceId };
}

async function defaultStopCapture(input: { workspaceId: string; workspacePath?: string }): Promise<WorkspaceCaptureResult> {
  const location = await resolveWorkspaceLocation(input);
  return { capture: await releaseWorkspaceCapture(location.workspacePath), workspaceId: input.workspaceId };
}

async function prepareWorkspace(req: Request<{ workspaceId: string }>): Promise<WorkspaceDescriptor> {
  const workspaceId = String(req.params.workspaceId ?? '');
  if (!workspaceId.trim()) {
    const error = new Error('workspaceId is required.');
    error.statusCode = 400;
    throw error;
  }
  return ensureWorkspace({
    workspaceId,
    branchName: req.query.branchName,
    requirementKey: req.query.requirementKey,
    workspacePath: req.query.workspacePath,
  });
}

async function runWorkspaceActivity<T>(
  req: Request<{ workspaceId: string }>,
  operation: () => T | Promise<T>,
  activity?: <U>(workspaceId: string, task: () => U | Promise<U>) => Promise<U>,
): Promise<T> {
  if (!activity) return operation();
  const workspaceId = String(req.params.workspaceId ?? '');
  const location = await resolveWorkspaceLocation({
    workspaceId,
    workspacePath: req.query.workspacePath,
  });
  return activity<T>(workspaceId, () => activity<T>(location.workspacePath, operation));
}

function parseOptionalKnowledgeRevision(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const revision = typeof value === 'string' ? value.trim() : '';
  if (/^[a-f0-9]{40,64}$/i.test(revision)) return revision;
  const error = new Error('knowledgeRevision must be a Git revision.');
  error.statusCode = 400;
  throw error;
}

function toWorkspaceResponse(workspace: WorkspaceDescriptor): WorkspaceResponse {
  return {
    id: workspace.workspaceId,
    branchName: workspace.branchName,
    workspaceFolder: workspace.workspaceFolder,
    workspacePath: workspace.workspacePath,
  };
}

  return router;
}

export { createWorkspacesRouter };
