import { startService } from './src/http/startService';

startService().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
