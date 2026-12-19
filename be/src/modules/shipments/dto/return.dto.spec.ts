import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { InspectionLineDto } from './return.dto';

async function errorsOf(result: string): Promise<string[]> {
  const dto = plainToInstance(InspectionLineDto, { seller_sku: 'A', quantity: 1, result });
  return (await validate(dto)).map((error) => error.property);
}

describe('InspectionLineDto — kiểm hàng hoàn chỉ còn nhập lại hoặc loại bỏ', () => {
  it.each(['restock', 'discard'])('nhận kết quả %s', async (result) => {
    expect(await errorsOf(result)).toEqual([]);
  });

  it('không còn nhận "quarantine" (đã bỏ bước cách ly)', async () => {
    expect(await errorsOf('quarantine')).toEqual(['result']);
  });
});
