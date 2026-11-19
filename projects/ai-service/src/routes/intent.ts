const express = require('express') as typeof import('express');
const { judgeIntent } = require('../services/intentService');
const { analyzeIntent } = require('../services/intentAnalysisService');

const router = express.Router();

router.post('/judge', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(await judgeIntent({
      kind: body.kind,
      input: body.input,
      questions: body.questions,
      model: body.model,
      timeoutMs: body.timeoutMs,
    }));
  } catch (error) {
    next(error);
  }
});

router.post('/analyze', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(await analyzeIntent({
      kind: body.kind,
      input: body.input,
      questions: body.questions,
      preprocess: body.preprocess,
      judge: body.judge,
      model: body.model,
      timeoutMs: body.timeoutMs,
    }));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
