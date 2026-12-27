import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { AppException } from '../../common/exceptions/app-exception';
import { buildTemplateGuide } from '../packaging/engine';
import type { BoxSpec, GuideStepFacts } from '../packaging/engine';
import { SaveProcedureDto } from './dto/packing-procedure.dto';
import { PACKING_ERROR_CODES } from './packing.errors';
import { PackingProcedureService } from './packing-procedure.service';
import { DEFAULT_PROCEDURES, checkProcedure } from './utils/procedure.util';

/** AOFP-772 — quy trình mẫu (bước thao tác) của thùng / túi niêm phong. */
describe('checkProcedure', () => {
  const newCode = (): string => 'custom_abc123';
  const carton = DEFAULT_PROCEDURES.carton;

  it('quy trình mặc định của thùng và túi đều hợp lệ', () => {
    expect(checkProcedure('carton', DEFAULT_PROCEDURES.carton, newCode).ok).toBe(true);
    expect(checkProcedure('mailer', DEFAULT_PROCEDURES.mailer, newCode).ok).toBe(true);
  });

  it('thêm bước mới giữa quy trình: được cấp mã, cắt khoảng trắng thừa', () => {
    const result = checkProcedure('carton', [...carton.slice(0, 1), { text: '  Chèn giấy   hai bên. ', tip: ' ' }, ...carton.slice(1)], newCode);
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.steps[1]).toEqual({ code: 'custom_abc123', text: 'Chèn giấy hai bên.', tip: null });
  });

  it.each([
    ['slip', 'đặt phiếu đơn hàng'],
    ['count', 'đếm đủ món'],
    ['label', 'dán tem mã nhóm'],
  ])('xoá bước bắt buộc %s → báo rõ bước nào', (code, name) => {
    const result = checkProcedure('carton', carton.filter((s) => s.code !== code), newCode);
    expect(result).toEqual({ ok: false, message: expect.stringContaining(name) as string });
  });

  it('xoá được bước không bắt buộc (gập nắp) và đổi chỗ các bước', () => {
    const reordered = [...carton.filter((s) => s.code !== 'close')].reverse();
    expect(checkProcedure('carton', reordered, newCode).ok).toBe(true);
  });

  it('mất khối bước đặt món, bước lặp, bước của túi nằm trong quy trình thùng, bước thiếu câu → không hợp lệ', () => {
    expect(checkProcedure('carton', carton.filter((s) => s.code !== 'placements'), newCode).ok).toBe(false);
    expect(checkProcedure('carton', [...carton, ...carton.slice(2, 3)], newCode).ok).toBe(false);
    expect(checkProcedure('carton', [...carton, { code: 'seal', text: 'Dán nắp túi.' }], newCode).ok).toBe(false);
    expect(checkProcedure('carton', [...carton.slice(0, 2), { code: 'slip', text: '  ' }, ...carton.slice(3)], newCode).ok).toBe(false);
  });
});

describe('PackingProcedureService', () => {
  const userId = new Types.ObjectId().toString();
  const connection = {
    startSession: () => Promise.resolve({ withTransaction: (fn: () => Promise<unknown>) => fn(), endSession: () => Promise.resolve() }),
  };
  const users = { findById: () => ({ select: () => ({ lean: () => Promise.resolve({ name: 'Lan' }) }) }) };

  function model(active: Record<string, unknown> | null, byVersion: Record<string, unknown> | null = null): { findOne: jest.Mock; create: jest.Mock; updateMany: jest.Mock } {
    return {
      // get() hỏi bản đang bật (có sort); revert() hỏi theo version (không sort).
      findOne: jest.fn((filter: { version?: number }) =>
        filter.version === undefined ? { sort: () => ({ lean: () => Promise.resolve(active) }) } : { lean: () => Promise.resolve(byVersion) },
      ),
      create: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({}),
    };
  }
  const service = (m: ReturnType<typeof model>): PackingProcedureService => new PackingProcedureService(m as never, users as never, connection as never);
  const errorOf = async (run: Promise<unknown>): Promise<AppException> => {
    try {
      await run;
    } catch (error: unknown) {
      if (error instanceof AppException) return error;
      throw error;
    }
    throw new Error('không ném lỗi');
  };

  it('chưa ai sửa → quy trình mặc định, version 0, bước bắt buộc có cờ khoá', async () => {
    const view = await service(model(null)).get('carton');
    expect(view.version).toBe(0);
    expect(view.steps.map((s) => s.code)).toEqual(['placements', 'fill', 'slip', 'count', 'close', 'label']);
    expect(view.steps.filter((s) => s.locked).map((s) => s.code)).toEqual(['slip', 'count', 'label']);
    expect(view.steps[0]?.type).toBe('placements');
  });

  it('lưu: tạo version mới kèm tên người sửa và lý do, tắt bản cũ', async () => {
    const m = model(null);
    await service(m).save('carton', { expectedVersion: 0, steps: [...DEFAULT_PROCEDURES.carton, { text: 'Chèn giấy hai bên.' }], reason: 'missing_step' }, userId);
    const [[created]] = m.create.mock.calls[0] as [[{ steps: { code: string }[] }]];
    expect(created).toMatchObject({ kind: 'carton', version: 1, reason: 'missing_step', note: null, updated_by_name: 'Lan', reverted_from: null });
    expect(created.steps).toHaveLength(7);
    expect(created.steps[6]?.code).toMatch(/^custom_[a-z0-9]{12}$/);
    expect(m.updateMany).toHaveBeenCalledWith({ warehouse_id: null, kind: 'carton', version: { $ne: 1 }, is_active: true }, { $set: { is_active: false } }, expect.anything());
  });

  it('thiếu bước bắt buộc → 400, không ghi gì', async () => {
    const m = model(null);
    const error = await errorOf(service(m).save('carton', { expectedVersion: 0, steps: DEFAULT_PROCEDURES.carton.filter((s) => s.code !== 'slip'), reason: 'faster' }, userId));
    expect(error.errorCode).toBe(PACKING_ERROR_CODES.PROCEDURE_INVALID);
    expect(error.getStatus()).toBe(400);
    expect(m.create).not.toHaveBeenCalled();
  });

  it('lý do Khác mà không ghi chú → 400', async () => {
    const error = await errorOf(service(model(null)).save('carton', { expectedVersion: 0, steps: DEFAULT_PROCEDURES.carton, reason: 'other', note: ' ' }, userId));
    expect(error.errorCode).toBe(PACKING_ERROR_CODES.NOTE_REQUIRED);
  });

  it('bản đã bị người khác lưu trước → 409 nêu tên, giờ sửa và trả bản mới', async () => {
    const m = model({ kind: 'carton', version: 4, steps: DEFAULT_PROCEDURES.carton, updated_by_name: 'Lan', created_at: new Date('2026-12-27T07:05:00Z') });
    const error = await errorOf(service(m).save('carton', { expectedVersion: 3, steps: DEFAULT_PROCEDURES.carton, reason: 'faster' }, userId));
    expect(error.getStatus()).toBe(409);
    expect(error.message).toContain('Quy trình vừa được Lan sửa lúc 14:05');
    expect(error.details).toMatchObject({ procedure: { version: 4 } });
    expect(m.create).not.toHaveBeenCalled();
  });

  it('hai người lưu cùng lúc (trùng khoá version) → 409', async () => {
    const m = model(null);
    m.create.mockRejectedValue({ code: 11000 });
    const error = await errorOf(service(m).save('mailer', { expectedVersion: 0, steps: DEFAULT_PROCEDURES.mailer, reason: 'safer' }, userId));
    expect(error.errorCode).toBe(PACKING_ERROR_CODES.PROCEDURE_CONFLICT);
  });

  it('hoàn tác về bản cũ → tạo phiên bản MỚI chép các bước bản đó', async () => {
    const old = [...DEFAULT_PROCEDURES.carton].reverse();
    const m = model({ kind: 'carton', version: 5, steps: DEFAULT_PROCEDURES.carton, updated_by_name: 'Lan' }, { kind: 'carton', version: 2, steps: old });
    await service(m).revert('carton', 2, 5, userId);
    const [[created]] = m.create.mock.calls[0] as [[{ steps: { code: string }[] }]];
    expect(created).toMatchObject({ version: 6, reverted_from: 2, note: 'Hoàn tác về bản 2' });
    expect(created.steps.map((s) => s.code)).toEqual(old.map((s) => s.code));
  });

  describe('theo từng kho', () => {
    const warehouse = new Types.ObjectId();
    const sharedSteps = [...DEFAULT_PROCEDURES.carton, { code: 'custom_abc123', text: 'Chèn giấy hai bên.', tip: null }];
    /** Model có bản dùng chung (version 3); kho chỉ có bản riêng khi truyền `own`. */
    function scoped(own: Record<string, unknown> | null): { findOne: jest.Mock; create: jest.Mock; updateMany: jest.Mock } {
      const shared = { kind: 'carton', version: 3, steps: sharedSteps, updated_by_name: 'Lan', warehouse_id: null };
      return {
        findOne: jest.fn((filter: { warehouse_id: Types.ObjectId | null }) => ({ sort: () => ({ lean: () => Promise.resolve(filter.warehouse_id === null ? shared : own) }) })),
        create: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({}),
      };
    }

    it('kho chưa có quy trình riêng → dùng các bước của bản dùng chung, version 0, đánh dấu đang kế thừa', async () => {
      const view = await service(scoped(null)).get('carton', warehouse.toString());
      expect(view).toMatchObject({ warehouseId: warehouse.toString(), inherited: true, version: 0, updatedByName: null });
      expect(view.steps.map((s) => s.code)).toContain('custom_abc123');
      expect(await service(scoped(null)).snapshot('carton', warehouse.toString())).toHaveLength(sharedSteps.length);
    });

    it('lưu cho một kho → tạo bản riêng của kho đó (version 1), không đụng bản dùng chung', async () => {
      const m = scoped(null);
      await service(m).save('carton', { expectedVersion: 0, steps: DEFAULT_PROCEDURES.carton, reason: 'faster' }, userId, null, warehouse.toString());
      const [[created]] = m.create.mock.calls[0] as [[{ warehouse_id: Types.ObjectId; version: number }]];
      expect(String(created.warehouse_id)).toBe(warehouse.toString());
      expect(created.version).toBe(1);
      const [filter] = m.updateMany.mock.calls[0] as [{ warehouse_id: Types.ObjectId }];
      expect(String(filter.warehouse_id)).toBe(warehouse.toString());
    });

    it('kho đã có bản riêng → dùng bản của kho, không kế thừa', async () => {
      const own = { kind: 'carton', version: 2, steps: DEFAULT_PROCEDURES.carton, updated_by_name: 'Hoa', warehouse_id: warehouse };
      const view = await service(scoped(own)).get('carton', warehouse.toString());
      expect(view).toMatchObject({ inherited: false, version: 2, updatedByName: 'Hoa' });
      expect(view.steps.map((s) => s.code)).not.toContain('custom_abc123');
    });
  });

  it('DTO: thiếu expected_version hoặc lý do lạ → không hợp lệ', async () => {
    const errs = async (body: Record<string, unknown>): Promise<number> => (await validate(plainToInstance(SaveProcedureDto, body))).length;
    expect(await errs({ steps: DEFAULT_PROCEDURES.carton, reason: 'faster' })).toBe(1);
    expect(await errs({ expected_version: 0, steps: DEFAULT_PROCEDURES.carton, reason: 'vui' })).toBe(1);
    expect(await errs({ expected_version: 0, steps: DEFAULT_PROCEDURES.carton, reason: 'faster' })).toBe(0);
  });
});

describe('tóm tắt hướng dẫn mẫu không còn câu việc chung', () => {
  const box: BoxSpec = {
    code: 'CTN-015',
    name: 'Thùng 25×20×10',
    inner: { length_mm: 250, width_mm: 200, height_mm: 100 },
    outer: { length_mm: 256, width_mm: 206, height_mm: 106 },
    tare_g: 120,
    max_load_g: 5000,
    price_vnd: null,
  };
  const fact: GuideStepFacts = {
    step: 1,
    item_key: 'ATHUN-021#1',
    sku: 'ATHUN-021',
    product_type: 'áo thun',
    zip_bag: null,
    folded_in_half: false,
    folded_in_quarter: false,
    is_fragile: false,
    no_stack_on_top: false,
    position: 'chính giữa thùng',
    orientation_hint: 'để nguyên chiều như trên kệ, mặt trên hướng lên',
    rests_on: [],
    layer: 1,
    size_mm: { dx: 180, dy: 120, dz: 40 },
  };

  it.each([
    ['thùng', box],
    ['túi niêm phong', { ...box, kind: 'mailer' as const }],
  ])('%s: không nhắc đặt phiếu, đếm lại, dán thùng, dán tem — các việc đó là bước của quy trình mẫu', (_name, b) => {
    const { summary } = buildTemplateGuide([fact], b, 0.8, [{ name: 'Gối hơi', quantity: 2, unit: 'cái' }]);
    expect(summary).not.toMatch(/phiếu|Đếm lại|dán thùng|dán tem|ép bớt/i);
    expect(summary).toContain(b.code);
  });

  it('thùng: tóm tắt vẫn liệt kê vật tư chèn cần chuẩn bị', () => {
    expect(buildTemplateGuide([fact], box, 0.8, [{ name: 'Gối hơi', quantity: 2, unit: 'cái' }]).summary).toContain('2 cái Gối hơi');
  });
});
