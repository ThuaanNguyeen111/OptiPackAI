/// Sàn kết nối được (mã → tên hiển thị). Thêm sàn mới thì thêm ở đây, mọi màn tự hiện.
const platformNames = {'lazada': 'Lazada', 'aurelle': 'AURELLE', 'chophien': 'Chợ Phiên', 'tiki': 'Tiki'};

/// Mã sàn từ máy chủ → tên hiển thị. Sàn chưa có tên thì viết hoa chữ đầu của mã.
String platformName(Object? platform) {
  final code = '${platform ?? ''}'.trim().toLowerCase();
  if (code.isEmpty) return '';
  return platformNames[code] ?? (code == 'tiktok' ? 'TikTok Shop' : '${code[0].toUpperCase()}${code.substring(1)}');
}
