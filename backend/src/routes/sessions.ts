import express, { Request, Response, RequestHandler } from 'express';
import { authenticateToken as defaultAuthenticateToken, AuthRequest } from '../middleware/auth';
import defaultSessionService, { SessionService } from '../services/sessionService';

export interface SessionsRouterDeps {
  sessionService?: SessionService;
  authenticateToken?: RequestHandler;
}

export function createSessionsRouter(deps: SessionsRouterDeps = {}) {
  const sessionService = deps.sessionService ?? defaultSessionService;
  const authenticate = deps.authenticateToken ?? defaultAuthenticateToken;

  const router = express.Router();

  router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
    try {
      const sessions = await sessionService.getUserActiveSessions(req.user!.id);
      res.json({ success: true, data: sessions });
    } catch (error) {
      res.status(500).json({ success: false, error: 'Failed to get sessions' });
    }
  });

  router.get('/token/:token', async (req: Request, res: Response) => {
    try {
      const { token } = req.params;
      const session = await sessionService.getActiveSession(token);

      if (!session) {
        return res.status(404).json({ success: false, error: 'Session not found or expired' });
      }

      res.json({ success: true, data: session });
    } catch (error) {
      res.status(500).json({ success: false, error: 'Failed to get session' });
    }
  });

  return router;
}

export default createSessionsRouter();
