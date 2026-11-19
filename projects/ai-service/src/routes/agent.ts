const express = require('express') as typeof import('express');
const { createInlineContentDisposition } = require('../utils/contentDisposition');
import type { AgentService } from '../types.js';
import type { SessionAdmin } from '../services/agent/sessionRetention.js';
import type { Router } from 'express';

const CLIPBOARD_FILE_LIMIT = '50mb';

function createAgentRouter(agent: AgentService, admin?: SessionAdmin): Router {
if (!agent) {
  throw new TypeError('创建 Agent router 需要显式提供 Agent service。');
}
const router = express.Router();

router.get('/suggestions', async (req, res, next) => {
  try {
    res.json(await agent.listSuggestions({
      sessionId: req.query.sessionId,
    }));
  } catch (error) {
    next(error);
  }
});

router.get('/sessions', (req, res) => {
  res.json(agent.listAgentSessions({
    workspaceId: req.query.workspaceId,
  }));
});

router.get('/sessions/search', async (req, res, next) => {
  try {
    res.json(await agent.searchAgentSessions({
      keyword: req.query.keyword,
      workspaceId: req.query.workspaceId,
    }));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions', async (req, res, next) => {
  try {
    res.status(201).json(await agent.createAgentSession(req.body));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/rebind-workspace', async (req, res, next) => {
  try {
    res.json(await agent.rebindAgentSessions(req.body));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/cleanup', async (req, res, next) => {
  try {
    if (!admin) throw unavailableSessionAdminError();
    res.json(await admin.cleanup(req.body));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:sessionId/purge', async (req, res, next) => {
  try {
    if (!admin) throw unavailableSessionAdminError();
    res.json(await admin.purge(req.params.sessionId));
  } catch (error) {
    next(error);
  }
});

router.get('/sessions/:sessionId/events', async (req, res, next) => {
  try {
    res.json(await agent.listEvents(req.params.sessionId, {
      after: req.query.after,
      before: req.query.before,
      limit: req.query.limit,
    }));
  } catch (error) {
    next(error);
  }
});

router.get('/sessions/:sessionId/stream', async (req, res, next) => {
  try {
    const snapshot = await agent.listEvents(req.params.sessionId, {
      after: req.query.after,
      before: req.query.before,
      limit: req.query.limit,
    });

    res.writeHead(200, {
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Content-Type': 'text/event-stream',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: snapshot\n`);
    res.write(`data: ${JSON.stringify(snapshot)}\n\n`);

    const unsubscribe = agent.streamEvents(req.params.sessionId, (event) => {
      res.write(`event: agent-event\n`);
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat\n\n`);
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      res.end();
    });
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:sessionId/turns', async (req, res, next) => {
  try {
    res.status(201).json(await agent.startTurn(req.params.sessionId, req.body));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:sessionId/turns/:turnId/fork', async (req, res, next) => {
  try {
    res.status(201).json(await agent.forkTurn(req.params.sessionId, req.params.turnId, req.body));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:sessionId/files', express.raw({ type: '*/*', limit: CLIPBOARD_FILE_LIMIT }), async (req, res, next) => {
  try {
    res.status(201).json(await agent.saveClipboardFile(req.params.sessionId, {
      buffer: req.body,
      batchId: req.query.batchId,
      name: req.query.name,
      overwrite: parseBooleanQuery(req.query.overwrite),
      relativePath: req.query.relativePath,
      type: req.query.type || req.headers['content-type'],
    }));
  } catch (error) {
    next(error);
  }
});

router.get('/sessions/:sessionId/files/raw', async (req, res, next) => {
  try {
    const file = await agent.readSessionFile(req.params.sessionId, {
      path: req.query.path,
    });

    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', file.type);
    res.setHeader('Content-Length', file.size);
    res.setHeader('Content-Disposition', createInlineContentDisposition(file.name));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(file.content);
  } catch (error) {
    next(error);
  }
});

router.patch('/sessions/:sessionId', async (req, res, next) => {
  try {
    res.json(await agent.updateSessionMetadata(req.params.sessionId, req.body));
  } catch (error) {
    next(error);
  }
});

router.delete('/sessions/:sessionId', async (req, res, next) => {
  try {
    res.json(await agent.deleteAgentSession(req.params.sessionId));
  } catch (error) {
    next(error);
  }
});

router.post('/sessions/:sessionId/interrupt', async (req, res, next) => {
  try {
    res.json(await agent.interrupt(req.params.sessionId));
  } catch (error) {
    next(error);
  }
});

function unavailableSessionAdminError(): Error {
  const error = new Error('会话回收接口未启用。');
  error.statusCode = 503;
  return error;
}

function parseBooleanQuery(value: unknown): boolean {
  return /^(1|true)$/i.test(String(value || '').trim());
}

return router;
}

export { createAgentRouter };
