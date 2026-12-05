-- CreateEnum
CREATE TYPE "StockPool" AS ENUM ('WHOLESALE', 'RETAIL');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN "packSize" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Product" ADD COLUMN "wholesaleOnHand" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Product" ADD COLUMN "retailCostPrice" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- Existing stock stays on the retail counter. Its cost becomes the retail piece cost.
UPDATE "Product" SET "retailCostPrice" = "costPrice";

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN "pool" "StockPool" NOT NULL DEFAULT 'RETAIL';
ALTER TABLE "StockIntakeItem" ADD COLUMN "pool" "StockPool" NOT NULL DEFAULT 'RETAIL';

-- CreateTable
CREATE TABLE "StockTransfer" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "packs" INTEGER NOT NULL,
    "packSize" INTEGER NOT NULL,
    "units" INTEGER NOT NULL,
    "packCost" DECIMAL(12,2) NOT NULL,
    "packPrice" DECIMAL(12,2) NOT NULL,
    "wholesaleProfit" DECIMAL(12,2) NOT NULL,
    "retailUnitCost" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockTransfer_productId_idx" ON "StockTransfer"("productId");
CREATE INDEX "StockTransfer_createdAt_idx" ON "StockTransfer"("createdAt");

-- AddForeignKey
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockTransfer" ADD CONSTRAINT "StockTransfer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
