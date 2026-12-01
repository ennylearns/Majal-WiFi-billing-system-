import { Request, Response, NextFunction, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import defaultUserAuthService, {
  AuthConfigurationError,
  AuthenticatedUser,
  InactiveOrMissingUserError,
  UserAuthService,
} from '../services/userAuthService';

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

interface TokenVerifier {
  verifyToken(token: string): Promise<AuthenticatedUser>;
}

function isTokenVerifier(dep: unknown): dep is TokenVerifier {
  return (
    typeof dep === 'object' &&
    dep !== null &&
    typeof (dep as TokenVerifier).verifyToken === 'function'
  );
}

function resolveUserAuthService(dep?: UserAuthService | PrismaClient): TokenVerifier {
  if (!dep) {
    return defaultUserAuthService;
  }
  if (dep instanceof UserAuthService || isTokenVerifier(dep)) {
    return dep;
  }
  return new UserAuthService(dep);
}

export const createAuthenticateToken = (
  dep?: UserAuthService | PrismaClient
): RequestHandler => {
  const userAuthService = resolveUserAuthService(dep);

  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Access token required' });
    }

    try {
      req.user = await userAuthService.verifyToken(token);
      next();
    } catch (error) {
      if (error instanceof AuthConfigurationError) {
        return res.status(500).json({ error: error.message });
      }
      if (error instanceof InactiveOrMissingUserError) {
        return res.status(401).json({ error: error.message });
      }
      return res.status(403).json({ error: 'Invalid token' });
    }
  };
};

export const authenticateToken = createAuthenticateToken();

export const requireRole = (roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
};
