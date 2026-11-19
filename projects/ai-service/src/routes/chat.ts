const express = require('express') as typeof import('express');
const { completeChat } = require('../services/chatService');

const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    res.json(await completeChat({
      messages: body.messages,
      model: body.model,
      temperature: body.temperature,
      responseFormat: body.responseFormat,
      maxTokens: body.maxTokens,
      timeoutMs: body.timeoutMs,
      reasoningEffort: body.reasoningEffort,
      extraBody: body.extraBody,
    }));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
