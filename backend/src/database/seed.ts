import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from './db';

async function main() {
  console.log('🌱 Seeding database...');

  const email = process.env.ADMIN_EMAIL?.trim();
  const rawPassword = process.env.ADMIN_PASSWORD;
  if (!email || !rawPassword) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required');
  }

  const hashedPassword = await bcrypt.hash(rawPassword, 10);

  const majalOperator = await prisma.operator.upsert({
    where: { slug: 'majal' },
    update: {},
    create: {
      name: 'MAJAL ISP',
      slug: 'majal',
      billingExempt: true,
      subscriptionStatus: 'ACTIVE',
    },
  });

  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      password: hashedPassword,
      role: 'PLATFORM_ADMIN',
      operatorId: null,
      isActive: true,
    },
    create: {
      email,
      phone: '+2340000000000',
      password: hashedPassword,
      role: 'PLATFORM_ADMIN',
      operatorId: null,
      isActive: true,
    },
  });

  console.log('✅ Operator ready:', majalOperator.slug);
  console.log('✅ Platform Admin user ready:', admin.email);
  console.log('🎉 Database seeded successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });