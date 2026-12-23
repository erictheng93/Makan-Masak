import common from "@makanmasak/i18n/locales/vi-VN/common.json";
import customer from "@makanmasak/i18n/locales/vi-VN/customer.json";
export const waitingListViVn = {
  orderAttempt: {
    earlierPlaced: "Đơn hàng trước đó của bạn đã được gửi thành công.",
    earlierPlacedCartKept:
      "Đơn hàng trước đó của bạn đã được gửi thành công. Các món bạn thêm sau vẫn còn trong giỏ; vui lòng đặt riêng.",
    cancelPaidRequiresStaff:
      "Đơn hàng này đã thanh toán. Vui lòng nhờ nhân viên hủy.",
  },
  pwa: {
    installTitle: "Cài đặt MakanMasak",
    installDescription: "Mở thực đơn và theo dõi đơn hàng từ màn hình chính.",
    installAction: "Cài ứng dụng",
  },
  customerNavigation: {
    vendors: "Gian hàng",
    maps: "Bản đồ",
    flashlight: "Đèn flash",
  },
  customizationLimits: {
    decrease: "Giảm",
    increase: "Tăng",
    maxSelections: "Chọn tối đa {count}",
  },
  waitingList: {
    minutesShort: "{minutes} phút",
    status: {
      waiting: "Đang chờ",
      called: "Đã gọi",
      confirmed: "Đã xác nhận đến",
      seated: "Đã vào bàn",
      cancelled: "Đã hủy",
      expired: "Đã hết hạn",
      no_show: "Không đến",
      unknown: "Trạng thái không xác định",
    },
    form: {
      name: "Họ tên",
      namePlaceholder: "Tên của bạn",
      phone: "Điện thoại",
      phonePlaceholder: "0912 345 678",
      partySize: "Số khách",
      partySizeOption: "{size} người",
      notes: "Ghi chú",
      notesPlaceholder: "Yêu cầu thêm (tùy chọn)",
    },
    join: {
      title: "Tham gia danh sách chờ",
      subtitle: "Lấy số và theo dõi trạng thái bàn của bạn.",
      submit: "Vào hàng chờ",
      lookup: "Tra cứu vé của tôi",
      history: "Xem lịch sử",
      nowWaiting: "Đang chờ",
      estimatedWait: "Thời gian chờ ước tính",
    },
    history: {
      title: "Lịch sử chờ",
      subtitle: "Tra cứu các vé chờ gần đây bằng số điện thoại.",
      submit: "Tải lịch sử",
      loading: "Đang tải...",
      empty: "Không tìm thấy lịch sử chờ.",
      loadFailed: "Không thể tải lịch sử chờ.",
      partySummary: "{size} khách",
      openTicket: "Mở vé",
    },
    ticket: {
      title: "Vé chờ của tôi",
      loading: "Đang tải vé",
      queueNumber: "Số thứ tự",
      partiesAhead: "Nhóm phía trước",
      estimatedWait: "Thời gian chờ ước tính",
      confirmArrival: "Xác nhận đã đến",
      preOrder: "Đặt món trước",
      cancel: "Hủy vé",
      cancelAnyway: "Vẫn hủy vé",
      paidPreOrderNotice:
        "Món đặt trước của bạn đã được thanh toán. Hủy vé không hủy món và không tự động hoàn tiền. Vui lòng liên hệ nhân viên.",
      rejoin: "Lấy số mới",
      backHome: "Về trang chủ",
    },
    errors: {
      invalidPhone: "Nhập số di động Đài Loan bắt đầu bằng 09.",
      rateLimited:
        "Mạng này đã đăng ký chờ quá nhiều lần. Hãy thử lại sau hoặc nhờ nhân viên ghi tên.",
      joinFailed: "Không thể vào hàng chờ. Vui lòng thử lại.",
      lookupFailed: "Không tìm thấy vé hợp lệ cho số điện thoại này.",
      ticketLoadFailed: "Không thể tải vé này.",
      cancelFailed: "Không thể hủy vé này.",
      confirmFailed: "Không thể xác nhận đã đến.",
      estimateFailed: "Không thể cập nhật thời gian chờ dự kiến.",
    },
  },
};

export default { ...common, ...customer, ...waitingListViVn };
