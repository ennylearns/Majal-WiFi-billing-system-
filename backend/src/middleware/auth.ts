import { Request, Response, NextFunction, RequestHandler } from 'express';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { prisma as defaultPrisma } from '../database/db';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email?: string | null;
    phone: string;
    role: string;
  };
}

export const createAuthenticateToken = (prismaClient: PrismaClient = defaultPrisma): RequestHandler => {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      return res.status(401).json({ error: 'Access token required' });
    }

    try {
      const jwtSecret = process.env.JWT_SECRET;
      if (!jwtSecret) {
        return res.status(500).json({ error: 'JWT_SECRET not configured' });
      }
      const decoded = jwt.verify(token, jwtSecret) as any;

      const user = await prismaClient.user.findUnique({
        where: { id: decoded.userId },
        select: { id: true, email: true, phone: true, role: true, isActive: true }
      });

      if (!user || !user.isActive) {
        return res.status(401).json({ error: 'Invalid or inactive user' });
      }

      req.user = {
        id: user.id,
        email: user.email,
        phone: user.phone,
        role: user.role
      };
      next();
    } catch (error) {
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