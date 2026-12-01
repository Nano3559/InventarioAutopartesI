import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { multerImagenes } from '../common/image-upload';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/current-user.decorator';
import { ProductsService } from './products.service';
import { DemandPredictionService } from './demand-prediction.service';
import { PredictSuccessDto } from './dto/predict-success.dto';
import type { ProductFilters } from './products.service';

const multerOptions = multerImagenes();

@Controller('products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'tienda', 'inventario')
export class ProductsController {
  constructor(
    private productsService: ProductsService,
    private demandPredictionService: DemandPredictionService,
  ) {}

  @Get()
  findAll(@Query() filters: ProductFilters) {
    return this.productsService.findAll(filters);
  }

  /**
   * Predicción de viabilidad comercial y rotación mediante Machine Learning (ONNX + k-NN).
   * Hito 4.
   */
  @Post('predict-success')
  predictSuccess(@Body() dto: PredictSuccessDto) {
    return this.demandPredictionService.predictSuccess(dto);
  }

  /**
   * Identifica el producto por su código de barras.
   * Debe declararse ANTES de `@Get(':id')`: si no, Express intenta parsear
   * "by-barcode" con ParseIntPipe y responde 400.
   */
  @Get('by-barcode/:codigo')
  findByBarcode(@Param('codigo') codigo: string) {
    return this.productsService.findByCodigo(codigo);
  }

  /** Resumen de demanda, días para agotamiento y salud comercial del producto (Hito 4) */
  @Get(':id/demand-summary')
  demandSummary(
    @Param('id', ParseIntPipe) id: number,
    @Query('locationId') locationId?: string,
  ) {
    return this.demandPredictionService.getDemandSummary(
      id,
      locationId ? parseInt(locationId, 10) : undefined,
    );
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.findOne(id);
  }

  /** Etiqueta PNG Code128 (solo barras). Asigna el código si no existe. */
  @Get(':id/barcode')
  async barcode(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const { png, codigo } = await this.productsService.renderBarcode(id);
    res.set({
      'Content-Type': 'image/png',
      'Content-Disposition': `inline; filename="etiqueta-${codigo}.png"`,
      'Cache-Control': 'no-store',
    });
    res.send(png);
  }

  /** Genera los códigos de todos los productos que aún no lo tengan. */
  @Post('barcode/generate-all')
  @Roles('admin')
  generateAllBarcodes() {
    return this.productsService.generarCodigosPendientes();
  }

  @Get(':id/stock')
  stock(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.stockByLocation(id);
  }

  @Post()
  @Roles('admin', 'inventario')
  create(@Body() body: any) {
    return this.productsService.create(body);
  }

  @Patch(':id')
  @Roles('admin')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.productsService.update(id, body);
  }

  @Delete(':id')
  @Roles('admin')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.remove(id);
  }

  @Post('search-by-image')
  @UseInterceptors(FileInterceptor('file', multerOptions))
  searchByImage(@UploadedFile() file: Express.Multer.File) {
    return this.productsService.searchByImage(file);
  }

  @Post(':id/image')
  @Roles('admin', 'inventario')
  @UseInterceptors(FileInterceptor('file', multerOptions))
  uploadImage(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.productsService.uploadImage(id, file);
  }

  @Patch(':id/stock')
  @Roles('admin', 'inventario')
  adjustStock(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { locationId: number; cantidad: number; motivo?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.productsService.ajustarStockManual(
      id,
      Number(body.locationId),
      Number(body.cantidad),
      user.id,
      body.motivo,
    );
  }

  @Patch(':id/toggle-active')
  @Roles('admin')
  toggleActive(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.toggleActive(id);
  }
}
