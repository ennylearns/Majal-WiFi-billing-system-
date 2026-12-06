-- AlterTable
ALTER TABLE "users" DROP COLUMN IF EXISTS "firstName",
DROP COLUMN IF EXISTS "lastName";

-- AlterTable
ALTER TABLE "sessions" DROP COLUMN IF EXISTS "dataUsed",
DROP COLUMN IF EXISTS "routerSessionId";

-- DropTable
DROP TABLE IF EXISTS "vouchers";

-- DropTable
DROP TABLE IF EXISTS "system_config";
