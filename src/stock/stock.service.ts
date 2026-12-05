import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StockMovementType, StockPool } from '@prisma/client';
import { money, roundMoney, toMoney } from '../common/money';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export type LockedProduct = {
  id: string;
  name: string;
  sku: string;
  quantityOnHand: number;
  wholesaleOnHand: number;
  packSize: number;
  reorderLevel: number;
  costPrice: string;
  retailCostPrice: string;
  wholesalePrice: string;
  isActive: boolean;
};

type MovementInput = {
  productId: string;
  quantity: number;
  type: StockMovementType;
  pool?: StockPool;
  note?: string;
  referenceId?: string;
  createdById?: string;
};

@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async lock(tx: Prisma.TransactionClient, productId: string): Promise<LockedProduct> {
    const rows = await tx.$queryRaw<LockedProduct[]>`
      SELECT
        "id",
        "name",
        "sku",
        "quantityOnHand",
        "wholesaleOnHand",
        "packSize",
        "reorderLevel",
        "costPrice"::text AS "costPrice",
        "retailCostPrice"::text AS "retailCostPrice",
        "wholesalePrice"::text AS "wholesalePrice",
        "isActive"
      FROM "Product"
      WHERE "id" = ${productId}
      FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Product not found');
    return rows[0];
  }

  async apply(tx: Prisma.TransactionClient, change: MovementInput) {
    if (!Number.isInteger(change.quantity) || change.quantity === 0) {
      throw new BadRequestException('Stock quantity must be a non-zero whole number');
    }
    const row = await this.lock(tx, change.productId);
    const pool = change.pool ?? StockPool.RETAIL;
    const current = pool === StockPool.WHOLESALE ? row.wholesaleOnHand : row.quantityOnHand;
    const next = current + change.quantity;
    if (next < 0) {
      const where = pool === StockPool.WHOLESALE ? 'wholesale packs' : 'retail pieces';
      throw new BadRequestException(
        `Not enough ${where} for ${row.name}. On hand: ${current}`,
      );
    }
    await tx.product.update({
      where: { id: change.productId },
      data: pool === StockPool.WHOLESALE ? { wholesaleOnHand: next } : { quantityOnHand: next },
    });
    await tx.stockMovement.create({
      data: {
        productId: change.productId,
        type: change.type,
        quantity: change.quantity,
        balanceAfter: next,
        pool,
        note: change.note,
        referenceId: change.referenceId,
        createdById: change.createdById,
      },
    });
    const retailOnHand = pool === StockPool.RETAIL ? next : row.quantityOnHand;
    await this.notifications.syncLowStock(tx, {
      id: row.id,
      name: row.name,
      sku: row.sku,
      quantityOnHand: retailOnHand,
      reorderLevel: row.reorderLevel,
    });
    return {
      ...row,
      quantityOnHand: retailOnHand,
      wholesaleOnHand: pool === StockPool.WHOLESALE ? next : row.wholesaleOnHand,
    };
  }

  async receive(
    tx: Prisma.TransactionClient,
    input: {
      productId: string;
      quantity: number;
      unitCost: number;
      pool?: StockPool;
      referenceId?: string;
      createdById?: string;
      note?: string;
    },
  ) {
    if (!Number.isInteger(input.quantity) || input.quantity < 1) {
      throw new BadRequestException('Received quantity must be at least 1');
    }
    const row = await this.lock(tx, input.productId);
    const pool = input.pool ?? StockPool.RETAIL;
    if (pool === StockPool.WHOLESALE) {
      const next = row.wholesaleOnHand + input.quantity;
      const oldCost = Number(row.costPrice);
      const newCost = roundMoney(
        (row.wholesaleOnHand * oldCost + input.quantity * input.unitCost) / next,
      );
      await tx.product.update({
        where: { id: input.productId },
        data: { wholesaleOnHand: next, costPrice: money(newCost) },
      });
      await tx.stockMovement.create({
        data: {
          productId: input.productId,
          type: StockMovementType.INTAKE,
          quantity: input.quantity,
          balanceAfter: next,
          pool,
          note: input.note,
          referenceId: input.referenceId,
          createdById: input.createdById,
        },
      });
      return { balance: next, units: input.quantity, costPrice: newCost };
    }

    const packSize = row.packSize > 0 ? row.packSize : 1;
    const units = input.quantity * packSize;
    const next = row.quantityOnHand + units;
    const oldCost = Number(row.retailCostPrice);
    const newCost = roundMoney(
      (row.quantityOnHand * oldCost + input.quantity * input.unitCost) / next,
    );
    await tx.product.update({
      where: { id: input.productId },
      data: { quantityOnHand: next, retailCostPrice: money(newCost) },
    });
    await tx.stockMovement.create({
      data: {
        productId: input.productId,
        type: StockMovementType.INTAKE,
        quantity: units,
        balanceAfter: next,
        pool,
        note: input.note,
        referenceId: input.referenceId,
        createdById: input.createdById,
      },
    });
    await this.notifications.syncLowStock(tx, {
      id: row.id,
      name: row.name,
      sku: row.sku,
      quantityOnHand: next,
      reorderLevel: row.reorderLevel,
    });
    return { balance: next, units, costPrice: newCost };
  }

  async transfer(
    tx: Prisma.TransactionClient,
    input: { productId: string; packs: number; createdById: string; note?: string },
  ) {
    if (!Number.isInteger(input.packs) || input.packs < 1) {
      throw new BadRequestException('Transfer at least 1 pack');
    }
    const row = await this.lock(tx, input.productId);
    if (row.wholesaleOnHand < input.packs) {
      throw new BadRequestException(
        `Not enough wholesale packs for ${row.name}. On hand: ${row.wholesaleOnHand}`,
      );
    }
    const packSize = row.packSize > 0 ? row.packSize : 1;
    const units = input.packs * packSize;
    const packCost = toMoney(row.costPrice);
    const packPrice = toMoney(row.wholesalePrice);
    const wholesaleNext = row.wholesaleOnHand - input.packs;
    const retailNext = row.quantityOnHand + units;
    const retailUnitCost = roundMoney(
      (row.quantityOnHand * Number(row.retailCostPrice) + input.packs * packPrice) / retailNext,
    );
    const wholesaleProfit = roundMoney((packPrice - packCost) * input.packs);

    await tx.product.update({
      where: { id: row.id },
      data: {
        wholesaleOnHand: wholesaleNext,
        quantityOnHand: retailNext,
        retailCostPrice: money(retailUnitCost),
      },
    });
    const transfer = await tx.stockTransfer.create({
      data: {
        productId: row.id,
        packs: input.packs,
        packSize,
        units,
        packCost: money(packCost),
        packPrice: money(packPrice),
        wholesaleProfit: money(wholesaleProfit),
        retailUnitCost: money(retailUnitCost),
        note: input.note?.trim() || null,
        createdById: input.createdById,
      },
    });
    await tx.stockMovement.create({
      data: {
        productId: row.id,
        type: StockMovementType.TRANSFER,
        quantity: -input.packs,
        balanceAfter: wholesaleNext,
        pool: StockPool.WHOLESALE,
        note: input.note?.trim() || 'Moved to retail',
        referenceId: transfer.id,
        createdById: input.createdById,
      },
    });
    await tx.stockMovement.create({
      data: {
        productId: row.id,
        type: StockMovementType.TRANSFER,
        quantity: units,
        balanceAfter: retailNext,
        pool: StockPool.RETAIL,
        note: input.note?.trim() || 'Received from wholesale',
        referenceId: transfer.id,
        createdById: input.createdById,
      },
    });
    await this.notifications.syncLowStock(tx, {
      id: row.id,
      name: row.name,
      sku: row.sku,
      quantityOnHand: retailNext,
      reorderLevel: row.reorderLevel,
    });
    return transfer;
  }
}
