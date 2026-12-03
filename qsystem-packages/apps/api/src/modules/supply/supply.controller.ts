import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { PurchaseOrderStatus, StockMovementType } from '@prisma/client';
import { AbilitiesFactory } from '../../common/abilities.factory';
import { CurrentUser, type RequestViewer } from '../../iam';
import { SupplyService } from './supply.service';

@Controller('api/v1/supply')
export class SupplyController {
  constructor(
    @Inject(SupplyService) private readonly supply: SupplyService,
    @Inject(AbilitiesFactory) private readonly abilities: AbilitiesFactory,
  ) {}

  private async viewer(user: RequestViewer | undefined) {
    return this.abilities.resolveViewer({
      id: user?.id ?? '',
      role: user?.role ?? 'EMPLOYEE',
    });
  }

  @Get('warehouses')
  async listWarehouses(@CurrentUser() user: RequestViewer | undefined) {
    return this.supply.listWarehouses(await this.viewer(user));
  }

  @Post('warehouses')
  async createWarehouse(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createWarehouse(await this.viewer(user), body);
  }

  @Get('purchase-catalog')
  async purchaseCatalog(@CurrentUser() user: RequestViewer | undefined) { return this.supply.purchaseCatalog(await this.viewer(user)); }

  @Get('products')
  async listProducts(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('q') q?: string,
  ) {
    return this.supply.listProducts(await this.viewer(user), q);
  }

  @Post('products')
  async createProduct(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createProduct(await this.viewer(user), body);
  }

  @Get('movements')
  async listMovements(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('type') type?: StockMovementType,
    @Query('q') q?: string,
  ) {
    return this.supply.listStockMovements(await this.viewer(user), { type, q });
  }

  @Post('movements')
  async createMovement(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createStockMovement(await this.viewer(user), body);
  }

  @Get('suppliers')
  async listSuppliers(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('q') q?: string,
  ) {
    return this.supply.listSuppliers(await this.viewer(user), q);
  }

  @Post('suppliers')
  async createSupplier(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createSupplier(await this.viewer(user), body);
  }

  @Get('purchase-requests')
  async listPurchaseRequests(@CurrentUser() user: RequestViewer | undefined) {
    return this.supply.listPurchaseRequests(await this.viewer(user));
  }

  @Post('purchase-requests')
  async createPurchaseRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createPurchaseRequest(await this.viewer(user), body);
  }

  @Post('purchase-requests/:id/approve')
  async approvePurchaseRequest(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.supply.approvePurchaseRequest(await this.viewer(user), id, body);
  }

  @Get('purchase-orders')
  async listPurchaseOrders(
    @CurrentUser() user: RequestViewer | undefined,
    @Query('status') status?: PurchaseOrderStatus,
  ) {
    return this.supply.listPurchaseOrders(await this.viewer(user), status);
  }

  @Post('purchase-orders')
  async createPurchaseOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Body() body: unknown,
  ) {
    return this.supply.createPurchaseOrder(await this.viewer(user), body);
  }

  @Post('purchase-orders/:id/receive')
  async receivePurchaseOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('id') id: string,
    @Body() body: { warehouseId?: string } | undefined,
  ) {
    return this.supply.receivePurchaseOrder(await this.viewer(user), id, body);
  }

  @Post('sales-orders/:orderId/issue')
  async issueStockForSalesOrder(
    @CurrentUser() user: RequestViewer | undefined,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
  ) {
    return this.supply.issueStockForSalesOrder(await this.viewer(user), orderId, body);
  }
}
