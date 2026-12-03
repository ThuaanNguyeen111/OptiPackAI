import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export const MATERIAL_LOOK_KINDS = ['box', 'mailer', 'cushioning', 'zip'] as const;
export type MaterialLookKind = (typeof MATERIAL_LOOK_KINDS)[number];

/**
 * 27/11/2026 — Admin chỉnh hình 3D của từng mã vật tư (thùng, túi niêm phong, vật liệu chống sốc,
 * túi zip). Tách collection riêng vì túi zip nằm ở `packaging_bags`, còn lại ở `packaging_materials`.
 * Chỉ ảnh hưởng hiển thị (trang Vật liệu + hướng dẫn đóng gói 3D); engine không đọc.
 */
@Schema({ collection: 'packaging_material_looks', timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } })
export class MaterialLook {
  @Prop({ type: String, required: true, unique: true }) code!: string;
  @Prop({ type: String, enum: MATERIAL_LOOK_KINDS, required: true }) kind!: MaterialLookKind;
  @Prop({ type: String, default: null }) material_type!: string | null;
  /** Màu thân (#rrggbb); null = màu của file / khung mặc định. */
  @Prop({ type: String, default: null }) color!: string | null;
  /** Độ đục của nilon túi zip (0.1–1); null = mặc định. */
  @Prop({ type: Number, default: null }) opacity!: number | null;
  /** Có diễn bước gập / đóng (nắp thùng, nắp túi, gập đôi túi zip, gấp vật liệu chèn). */
  @Prop({ type: Boolean, default: true }) fold!: boolean;
  /** false = hiện thẳng trạng thái cuối, không chạy chuyển động. */
  @Prop({ type: Boolean, default: true }) animate!: boolean;
  /** Hệ số tốc độ chuyển động (0.25–3). */
  @Prop({ type: Number, default: 1 }) speed!: number;
  created_at?: Date;
  updated_at?: Date;
}
export type MaterialLookDocument = HydratedDocument<MaterialLook>;
export const MaterialLookSchema = SchemaFactory.createForClass(MaterialLook);
