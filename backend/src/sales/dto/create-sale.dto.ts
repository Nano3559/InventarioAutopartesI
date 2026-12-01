import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class SaleItemDto {
  @IsInt()
  @IsPositive()
  productId: number;

  @IsInt()
  @IsPositive()
  cantidad: number;

  @IsNumber()
  @Min(0)
  precio: number;
}

export class PaymentDto {
  @IsString()
  @MaxLength(40)
  metodo: string;

  @IsNumber()
  @IsPositive()
  monto: number;
}

export class ClienteDto {
  @IsString()
  @MaxLength(160)
  nombre: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  ciNit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  celular?: string;
}

export class CreateSaleDto {
  @IsOptional()
  @IsIn(['menor', 'mayor'])
  tipo?: 'menor' | 'mayor';

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SaleItemDto)
  items: SaleItemDto[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  pagos: PaymentDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ClienteDto)
  cliente?: ClienteDto;

  @IsOptional()
  @IsBoolean()
  requiereFactura?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  lugarEntrega?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  paraQuien?: string;

  @IsOptional()
  @IsInt()
  @IsPositive()
  locationId?: number;
}
