import type { Messages } from "../types";

const viVN: Messages = {
  app: {
    footer: {
      copyright: "© 2026 MakanMasak. Mọi quyền được bảo lưu.",
    },
    tagline: {
      platformHosted: "Nền tảng vận hành",
    },
  },
  apply: {
    form: {
      businessName: {
        label: "Tên nhà hàng",
        placeholder: "ví dụ: Bếp Hoàng Gia",
      },
      contactEmail: {
        label: "Email",
        placeholder: "your@email.com",
      },
      contactName: {
        label: "Tên liên hệ",
        placeholder: "Tên của bạn",
      },
      contactPhone: {
        label: "Điện thoại",
        placeholder: "+1-234-567-8900",
      },
      address: { label: "Địa chỉ", placeholder: "ví dụ: 1 Đường Chính" },
      district: { label: "Quận", placeholder: "ví dụ: Quận Trung Tâm" },
      country: {
        label: "Quốc gia",
        placeholder: "Chọn quốc gia",
        options: { TW: "Đài Loan", MY: "Malaysia" },
      },
      city: { label: "Thành phố", placeholder: "Chọn thành phố" },
      market: {
        label: "Chợ hoặc khu thương mại",
        independent: "Tôi là cửa hàng độc lập ngoài khu chợ",
        retry: "Tải lại danh sách chợ",
        fetchError: "Không thể tải chợ cho thành phố này. Vui lòng thử lại.",
      },
      stallNumber: {
        label: "Số gian hàng (không bắt buộc)",
        placeholder: "ví dụ: A-12",
      },
      location: {
        failure:
          "Không thể nhận được vị trí hiện tại của bạn. Kiểm tra quyền vị trí hoặc nhập tọa độ theo cách thủ công.",
        help: "Được sử dụng để khám phá chợ đêm / quận và tìm kiếm gần đó. Sử dụng tọa độ mặt tiền cửa hàng hoặc gian hàng thực tế.",
        label: "Vị trí nhà hàng",
        latitudePlaceholder: "Vĩ độ, ví dụ: 24.147736",
        locating: "Đang định vị...",
        longitudePlaceholder: "Kinh độ, ví dụ: 120.673648",
        unsupported:
          "Trình duyệt này không hỗ trợ định vị địa lý. Nhập tọa độ bằng tay.",
        useCurrent: "Sử dụng vị trí hiện tại",
        manual: "Nhập tọa độ thủ công",
      },
      submit: "Gửi đơn đăng ký",
      subdomain: {
        available: "URL này có sẵn",
        emptyHint: "Để trống để tự động tạo",
        invalidFormat: "Chỉ cho phép chữ cái viết thường, số và dấu gạch nối",
        label: "URL mong muốn (Tùy chọn)",
        placeholder: "nhà hàng của bạn",
        suggestionsLabel: "Các lựa chọn thay thế được đề xuất:",
        taken: "URL này đã được sử dụng",
      },
      submitting: "Đang gửi...",
    },
    title: "Đơn đăng ký",
    submitErrors: {
      rateLimited:
        "Gửi quá nhiều lần. Mỗi mạng chỉ được gửi 5 lần mỗi giờ (lần gửi thất bại cũng được tính). Vui lòng thử lại sau giờ tiếp theo hoặc chuyển sang dữ liệu di động.",
      validation:
        "Một số thông tin không hợp lệ. Vui lòng kiểm tra từng ô và gửi lại.",
      cityNotInCountry:
        "Thành phố đã chọn không thuộc quốc gia này. Vui lòng chọn lại quốc gia và thành phố.",
      marketNotInCity:
        "Chợ đã chọn không thuộc thành phố này. Vui lòng chọn lại.",
      network: "Lỗi kết nối. Vui lòng kiểm tra mạng và thử lại.",
    },
    toast: {
      submitFailureFallback: "Gửi không thành công. Vui lòng thử lại sau.",
      submitSuccess: "Đơn đăng ký đã được gửi",
    },
    validation: {
      businessNameRequired: "Vui lòng nhập tên nhà hàng",
      contactNameRequired: "Vui lòng nhập tên liên hệ",
      emailInvalid: "Vui lòng nhập email hợp lệ",
      emailRequired: "Vui lòng nhập email",
      latitudeInvalid: "Vĩ độ phải nằm trong khoảng từ -90 đến 90",
      latitudeRequired: "Vui lòng nhập vĩ độ nhà hàng",
      longitudeInvalid: "Kinh độ phải nằm trong khoảng từ -180 đến 180",
      longitudeRequired: "Vui lòng nhập kinh độ của nhà hàng",
      phoneRequired: "Vui lòng nhập số điện thoại",
      addressRequired: "Vui lòng nhập địa chỉ",
      countryRequired: "Vui lòng chọn quốc gia",
      districtRequired: "Vui lòng nhập quận",
      cityRequired: "Vui lòng chọn thành phố",
      subdomainInvalidFormat:
        "Chỉ cho phép chữ cái viết thường, số và dấu gạch nối",
      subdomainTaken: "URL này đã được sử dụng",
      tooShort: "Phải có ít nhất 2 ký tự",
      phoneInvalid: "Số điện thoại phải từ 8 đến 20 ký tự",
      subdomainTooShort: "Phải có ít nhất 3 ký tự",
    },
    hint: "Mọi mục đều bắt buộc, trừ mục ghi là không bắt buộc.",
  },
  common: {
    back: "Quay lại",
    cancel: "Hủy bỏ",
    loading: "Đang tải...",
    submit: "Gửi",
    toast: {
      copiedToClipboard: "Đã sao chép vào bảng nhớ tạm",
    },
  },
  pageTitle: {
    home: "Đăng ký mở quán",
    apply: "Điền đơn đăng ký",
    success: "Đã gửi đơn",
    findApplication: "Tìm đơn đăng ký",
    status: "Trạng thái đơn đăng ký",
    default: "MakanMasak - Đăng ký mở quán",
  },

  home: {
    tour: {
      title: "Từ lúc gọi món đến khi lên bàn, nhìn là hiểu",
      subtitle:
        "Đây là màn hình thật của hệ thống, dùng cửa hàng và đơn hàng mẫu.",
      tryDemo: "Thử nhà hàng mẫu",
      tryDemoHint:
        "Mở trên điện thoại của bạn, giống như khách quét mã. Đơn hàng sẽ không thật sự được gửi đi.",
      steps: {
        order: {
          title: "Khách quét mã để gọi món",
          description:
            "Khách quét mã QR trên bàn và gọi món từ thực đơn có hình ảnh. Không cần tải ứng dụng.",
          alt: "Màn hình gọi món trên điện thoại của khách",
        },
        kitchen: {
          title: "Bếp nhận đơn ngay lập tức",
          description:
            "Đơn hàng hiện ngay trên máy tính bảng của bếp, xếp theo chờ xử lý, đang nấu và đã xong.",
          alt: "Bảng đơn hàng trên máy tính bảng của bếp",
        },
        tracking: {
          title: "Khách theo dõi được tiến độ",
          description:
            "Mỗi bước được cập nhật ngay trên điện thoại của khách, không cần hỏi món đã xong chưa.",
          alt: "Tiến độ đơn hàng trên điện thoại của khách",
        },
        dashboard: {
          title: "Chủ quán nắm doanh thu",
          description:
            "Doanh thu hôm nay, số đơn và bàn nào còn đang chờ, tất cả trên một màn hình.",
          alt: "Tổng quan của chủ quán trong trang quản trị",
        },
      },
    },
    cta: {
      button: "Bắt đầu ứng dụng",
      subtitle:
        "Điền đơn đăng ký, đội ngũ của chúng tôi sẽ liên hệ sau khi xét duyệt.",
      title: "Sẵn sàng để bắt đầu?",
    },
    features: {
      assisted: {
        description:
          "Đội ngũ của chúng tôi xét duyệt đơn, kích hoạt tài khoản và hướng dẫn bạn thiết lập cửa hàng",
        title: "Kích hoạt có hỗ trợ",
      },
      hosted: {
        description:
          "Chúng tôi vận hành hệ thống cho bạn — không cần tự dựng hay bảo trì máy chủ",
        title: "Nền tảng vận hành",
      },
      secure: {
        description:
          "Được xây dựng trên mạng biên toàn cầu của Cloudflare với tính năng bảo mật cấp doanh nghiệp.",
        title: "An toàn & đáng tin cậy",
      },
    },
    hero: {
      ctaApply: "Đăng ký ngay",
      ctaTour: "Xem cách hoạt động",
      subtitle:
        "Nền tảng vận hành · Dữ liệu an toàn · Được đội ngũ xét duyệt và kích hoạt",
      titleLine1: "Xây dựng nhà hàng của bạn",
      titleLine2: "Hệ thống quản lý chuyên dụng",
    },
  },
  plans: {
    enterprise: "Doanh nghiệp",
    professional: "chuyên nghiệp",
    standard: "Tiêu chuẩn",
    trial: "Dùng thử miễn phí",
  },
  success: {
    button: {
      backHome: "Quay lại trang chủ",
      viewStatus: "Xem trạng thái đơn đăng ký",
      goToAdmin: "Đi tới Bảng điều khiển dành cho quản trị viên",
    },
    statusLink: {
      savePrompt:
        "Hãy lưu liên kết này. Đây là cách duy nhất để kiểm tra tiến độ đơn đăng ký.",
      copy: "Sao chép liên kết trạng thái",
      emailed:
        "Chúng tôi đã gửi liên kết theo dõi đơn đăng ký đến email của bạn. Nếu sau vài phút chưa nhận được, hãy kiểm tra thư mục thư rác.",
    },
    contact: {
      prompt: "Có câu hỏi nào không? Liên hệ",
    },
    nextSteps: {
      deploy: {
        description:
          "Hệ thống chuyên dụng của bạn đang được triển khai, thường trong vòng vài phút. Chi tiết đăng nhập sẽ được gửi khi sẵn sàng.",
        title: "Triển khai hệ thống",
      },
      email: {
        description:
          "Sau khi được duyệt, nền tảng sẽ cung cấp tài khoản chủ quán và liên kết đặt mật khẩu. Dùng liên kết trạng thái để theo dõi đơn của bạn.",
        title: "Thông tin đăng nhập",
      },
      start: {
        description:
          "Sau khi nhận được thông tin đăng nhập, bạn có thể truy cập ngay vào bảng điều khiển quản trị và bắt đầu định cấu hình nhà hàng của mình.",
        title: "Bắt đầu",
      },
      title: "Điều gì xảy ra tiếp theo?",
    },
    subtitleLine1: "Chúng tôi đã nhận được đơn đăng ký nhà hàng của bạn.",
    subtitleLine2:
      "Sau khi nền tảng xét duyệt, chúng tôi sẽ kích hoạt tài khoản và tài nguyên lưu trữ của bạn.",
    summary: {
      copyApplicationId: "Sao chép mã đăng ký",
      applicationId: "ID ứng dụng",
      businessName: "Tên nhà hàng",
      contactEmail: "Email liên hệ",
      plan: "Kế hoạch đã chọn",
      tenantId: "ID người thuê",
      status: "Trạng thái ứng dụng",
      pendingReview: "Đang chờ nền tảng xét duyệt",
      title: "Tóm tắt ứng dụng",
    },
    title: "Ứng dụng đã được gửi!",
  },
  findApplication: {
    linkLabel: "Không tìm thấy liên kết trạng thái? Gửi lại cho tôi",
    title: "Tìm đơn đăng ký của tôi",
    subtitle:
      "Nhập email bạn đã dùng khi đăng ký, chúng tôi sẽ gửi lại liên kết trạng thái đơn.",
    emailLabel: "Email liên hệ",
    submit: "Gửi liên kết trạng thái",
    submitting: "Đang gửi...",
    sent: "Nếu email này có đơn đăng ký, liên kết trạng thái sẽ đến trong vài phút. Các liên kết trạng thái trước đây sẽ không dùng được nữa, hãy dùng email mới nhất. Mỗi đơn chỉ được gửi tối đa một liên kết trong 15 phút.",
    invalidEmail: "Vui lòng nhập địa chỉ email hợp lệ",
    failed: "Hiện không thể gửi. Vui lòng thử lại sau.",
    backHome: "Về trang chủ",
  },

  status: {
    title: "Trạng thái đơn đăng ký",
    subtitle: "Kiểm tra trạng thái xét duyệt mới nhất.",
    loading: "Đang tải trạng thái...",
    businessName: "Tên nhà hàng",
    currentStatus: "Trạng thái hiện tại",
    rejectionReason: "Lý do từ chối",
    completedHint:
      'Cửa hàng của bạn đã được kích hoạt. Hãy đặt mật khẩu bằng liên kết gửi đến email của bạn (hoặc liên kết do đội ngũ nền tảng cung cấp), rồi đăng nhập trang quản trị. Liên kết có hiệu lực 24 giờ; nếu đã hết hạn, hãy dùng "Quên mật khẩu" ở trang đăng nhập.',
    lastUpdated: "Làm mới để kiểm tra cập nhật mới nhất.",
    refresh: "Làm mới trạng thái",
    backHome: "Quay lại trang chủ",
    error: {
      missingLink: "Liên kết trạng thái này không đầy đủ.",
      invalidLink: "Liên kết trạng thái này không hợp lệ.",
      unavailable: "Không thể tải đơn đăng ký này. Vui lòng thử lại sau.",
    },
    labels: {
      pending: "Đang chờ xét duyệt",
      submitted: "Đang chờ xét duyệt",
      approved: "Đã phê duyệt",
      provisioning: "Đang thiết lập",
      completed: "Đã kích hoạt",
      rejected: "Không được phê duyệt",
    },
    steps: {
      submitted: "Đã gửi đơn",
      review: "Nền tảng xét duyệt",
      activation: "Kích hoạt tài khoản",
    },
  },
};

export default viVN;
