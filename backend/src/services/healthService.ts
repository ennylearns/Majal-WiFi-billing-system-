import defaultPrisma from '../database/db';
import wireguardService from './wireguardService';
import { WireguardClient } from './wireguardClient';

export type HealthStatus = 'ok' | 'error';

export interface ServiceHealth {
  status: HealthStatus;
  message?: string;
}

export interface HealthCheckResponse {
  postgres: ServiceHealth;
  bachs: ServiceHealth;
  wireguard: ServiceHealth;
}

export class HealthService {
  private prisma: any;
  private wireguard: WireguardClient;

  constructor(
    prismaClient: any = defaultPrisma,
    wireguardClient: WireguardClient = wireguardService
  ) {
    this.prisma = prismaClient;
    this.wireguard = wireguardClient;
  }

  public setPrisma(prismaClient: any): void {
    this.prisma = prismaClient;
  }

  public setWireguard(wireguardClient: WireguardClient): void {
    this.wireguard = wireguardClient;
  }

  public async checkPostgres(): Promise<ServiceHealth> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        message: 'Connected',
      };
    } catch (error: any) {
      return {
        status: 'error',
        message: error?.message || 'Database connection error',
      };
    }
  }

  public checkBachs(): ServiceHealth {
    const key = process.env.BACHS_API_KEY;
    if (key && key.trim().length > 0) {
      return {
        status: 'ok',
        message: 'Configured',
      };
    }
    return {
      status: 'error',
      message: 'BACHS_API_KEY is not set',
    };
  }

  public async checkWireguard(): Promise<ServiceHealth> {
    try {
      return await this.wireguard.checkHealth();
    } catch (error: any) {
      return {
        status: 'error',
        message: error?.message || 'WireGuard check failed',
      };
    }
  }

  public async checkHealth(): Promise<HealthCheckResponse> {
    const [postgres, wireguard] = await Promise.all([
      this.checkPostgres(),
      this.checkWireguard(),
    ]);
    const bachs = this.checkBachs();

    return {
      postgres,
      bachs,
      wireguard,
    };
  }
}

export const healthService = new HealthService();
export default healthService;
