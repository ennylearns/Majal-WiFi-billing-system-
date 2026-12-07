import express, { Request, Response, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import { body, validationResult } from 'express-validator';
import { createAuthenticateToken, AuthRequest } from '../middleware/auth';
import defaultUserAuthService, {
  DuplicateEmailError,
  InvalidCredentialsError,
  InvalidResetTokenError,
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

  router.post(
    '/operator/signup',
    [
      body('businessName').trim().notEmpty().withMessage('Business name is required'),
      body('email').isEmail().withMessage('Valid email required'),
      body('phone').trim().notEmpty().withMessage('Phone number is required'),
      body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ success: false, errors: errors.array() });
        }

        const { businessName, email, phone, password } = req.body;
        const result = await userAuthService.operatorSignup({
          businessName,
          email,
          phone,
          password,
        });

        res.status(201).json({
          success: true,
          data: result,
        });
      } catch (error) {
        if (error instanceof DuplicateEmailError) {
          return res.status(409).json({ success: false, error: error.message });
        }
        console.error('Operator signup error:', error);
        res.status(500).json({ success: false, error: 'Signup failed' });
      }
    }
  );

  router.post(
    '/forgot-password',
    [body('email').isEmail().withMessage('Valid email required')],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ success: false, errors: errors.array() });
        }

        await userAuthService.requestPasswordReset(req.body.email);
        res.json({
          success: true,
          message: 'If an account exists for that email, a password reset link has been sent.',
        });
      } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({ success: false, error: 'Failed to process password reset request' });
      }
    }
  );

  router.post(
    '/reset-password',
    [
      body('token').trim().notEmpty().withMessage('Reset token is required'),
      body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
    ],
    async (req: Request, res: Response) => {
      try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ success: false, errors: errors.array() });
        }

        await userAuthService.resetPassword(req.body.token, req.body.password);
        res.json({
          success: true,
          message: 'Password reset successful',
        });
      } catch (error) {
        if (error instanceof InvalidResetTokenError) {
          return res.status(400).json({ success: false, error: error.message });
        }
        console.error('Reset password error:', error);
        res.status(500).json({ success: false, error: 'Failed to reset password' });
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

  return router;
}

export default createAuthRouter();
