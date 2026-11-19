const express = require('express') as typeof import('express');
const { listDirectoryInventory } = require('../services/fileInventoryService');
const {
  getKnowledgeRepositoryStatus,
  prepareKnowledgeRepositoryForRead,
  updateKnowledgeRepository,
} = require('../services/knowledgeRepositoryService');

const router = express.Router();

router.get('/status', (_req, res) => {
  res.json(getKnowledgeRepositoryStatus());
});

router.post('/update', async (_req, res, next) => {
  try {
    res.json(await updateKnowledgeRepository());
  } catch (error) {
    next(error);
  }
});

router.post('/inventory', async (req, res, next) => {
  try {
    res.json(await prepareKnowledgeRepositoryForRead(async ({
      repositoryRoot,
      revision,
    }: { repositoryRoot: string; revision: string }) => ({
      ...await listDirectoryInventory(repositoryRoot, { roots: req.body?.roots }),
      revision,
    })));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
