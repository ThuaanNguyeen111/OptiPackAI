import { estimateParcel } from './estimate-parcel.util';

const shirt = { quantity: 1, weightKg: 0.3, lengthCm: 30, widthCm: 25, heightCm: 4 };

describe('estimateParcel', () => {
  it('1 áo → đúng cỡ áo, cộng cân bao bì', () => { expect(estimateParcel([shirt])).toEqual({ weight_g: 450, length_cm: 30, width_cm: 25, height_cm: 4 }); });
  it('3 áo → xếp chồng, chừa 20% chỗ trống', () => { expect(estimateParcel([{ ...shirt, quantity: 3 }])).toEqual({ weight_g: 1050, length_cm: 30, width_cm: 25, height_cm: 15 }); });
  it('món chưa khai kích thước → lấy cỡ một chiếc áo', () =>
    { expect(estimateParcel([{ quantity: 1, weightKg: null, lengthCm: null, widthCm: 0, heightCm: null }])).toEqual(estimateParcel([shirt])); });
  it('thứ tự món trong giỏ không làm đổi kết quả', () => {
    const shoes = { quantity: 1, weightKg: 1, lengthCm: 30, widthCm: 20, heightCm: 12 };
    expect(estimateParcel([shirt, shoes])).toEqual(estimateParcel([shoes, shirt]));
  });
});
