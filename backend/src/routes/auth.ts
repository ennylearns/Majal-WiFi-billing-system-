import express, { Request, Response, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import { body, validationResult } from 'express-validator';
import { createAuthenticateToken, AuthRequest } from '../middleware/auth';
import defaultUserAuthService, {
  InvalidCredentialsError,
  UserAuthService,
} from '../services/userAuthService';

export interface AuthRouterDeps {
  userAuthService?: UserAuthService;
  prisma?: PrismaClient;
  authenticateToken?: RequestHandler;
}

export function createAuthRouter(deps: AuthRouterDeps = {}) {
  const userAuthService =
    deps.userAuthService ??
    (deps.prisma ? new UserAuthService(deps.prisma) : defaultUserAuthService);
  const authenticate = deps.authenticateToken ?? createAuthenticateToken(userAuthService);

  const router = express.Router();

  router.post(
    '/admin/login',
    [
      body('email').isEmail().withMessage('Valid email required'),
      body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ success: false, errors: errors.array() });
        }

        const { email, password } = req.body;
        const result = await userAuthService.adminLogin({ email, password });

        res.json({
          success: true,
          data: result,
        });
      } catch (error) {
        if (error instanceof InvalidCredentialsError) {
          return res.status(401).json({ success: false, error: error.message });
        }
        console.error('Admin login error:', error);
        res.status(500).json({ success: false, error: 'Login failed' });
      }
    }
  );

  router.get('/me', authenticate, async (req: AuthRequest, res: Response) => {
    try {
      const user = await userAuthService.getProfile(req.user!.id);
      res.json({ success: true, data: user });
    } catch (error) {
      res.status(500).json({ success: false, error: 'Failed to get user info' });
    }
  });

  router.put(
    '/profile',
    authenticate,
    [
      body('firstName').optional().isLength({ min: 2 }),
      body('lastName').optional().isLength({ min: 2 }),
      body('email').optional().isEmail(),
    ],
    async (req: AuthRequest, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ success: false, errors: errors.array() });
        }

        const { firstName, lastName, email } = req.body;
        const user = await userAuthService.updateProfile(req.user!.id, {
          firstName,
          lastName,
          email,
        });

        res.json({ success: true, data: user });
      } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to update profile' });
      }
    }
  );

  return router;
}

export default createAuthRouter();
