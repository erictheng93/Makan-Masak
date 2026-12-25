const zhTW = {
  common: {
    back: "返回",
    cancel: "取消",
    submit: "提交",
    loading: "載入中...",
    toast: {
      copiedToClipboard: "已複製到剪貼簿",
    },
  },

  app: {
    tagline: {
      platformHosted: "平台代管",
    },
    footer: {
      copyright: "© 2026 MakanMasak. All rights reserved.",
    },
  },

  pageTitle: {
    home: "開店申請",
    apply: "填寫申請",
    success: "申請成功",
    findApplication: "找回申請",
    status: "申請狀態",
    default: "MakanMasak 開店申請",
  },

  home: {
    hero: {
      titleLine1: "為您的餐廳打造",
      titleLine2: "專屬管理系統",
      subtitle: "平台代管 · 資料安全 · 專人審核開通",
      ctaApply: "立即申請",
      ctaTour: "看看怎麼運作",
    },
    features: {
      hosted: {
        title: "平台代管",
        description: "系統由平台維運，不需要自己架設主機或管理伺服器",
      },
      secure: {
        title: "安全可靠",
        description: "基於 Cloudflare 全球邊緣網絡，企業級安全防護",
      },
      assisted: {
        title: "專人開通",
        description: "平台團隊審核後為您開通帳號，並引導完成開店設定",
      },
    },
    tour: {
      title: "從點餐到出餐，一次看懂",
      subtitle: "以下都是系統的實際畫面，店家與訂單是示範資料。",
      tryDemo: "親自試試示範店",
      tryDemoHint: "用手機打開，就像客人掃碼一樣。訂單不會真的送出。",
      steps: {
        order: {
          title: "客人掃碼點餐",
          description:
            "客人用手機掃桌上的 QR Code，看著照片點餐，不用下載 App。",
          alt: "客人手機上的點餐畫面",
        },
        kitchen: {
          title: "廚房即時收單",
          description:
            "訂單立刻出現在廚房平板，依待處理、製作中、準備完成排好。",
          alt: "廚房平板上的訂單看板",
        },
        tracking: {
          title: "客人看得到進度",
          description:
            "餐點做到哪一步，客人手機上即時更新，不用再問「好了沒」。",
          alt: "客人手機上的訂單進度",
        },
        dashboard: {
          title: "老闆隨時掌握營收",
          description: "今天賣了多少、幾張訂單、哪桌還在等，後台一眼看完。",
          alt: "老闆後台的店主總覽",
        },
      },
    },
    cta: {
      title: "準備好開始了嗎？",
      subtitle: "填寫申請表單，平台團隊審核後會與您聯繫",
      button: "開始申請",
    },
  },

  apply: {
    title: "填寫申請資料",
    form: {
      businessName: {
        label: "餐廳名稱",
        placeholder: "例如：御膳房",
      },
      contactName: {
        label: "聯絡人姓名",
        placeholder: "您的姓名",
      },
      contactEmail: {
        label: "Email",
        placeholder: "your@email.com",
      },
      contactPhone: {
        label: "聯絡電話",
        placeholder: "02-1234-5678",
      },
      address: { label: "店家地址", placeholder: "例如：中山路 1 號" },
      district: { label: "鄉鎮市區", placeholder: "例如：西屯區" },
      country: {
        label: "國家",
        placeholder: "請選擇國家",
        options: { TW: "台灣", MY: "馬來西亞" },
      },
      city: { label: "縣市", placeholder: "請選擇縣市" },
      market: {
        label: "夜市／商圈",
        independent: "我是獨立店面，不屬於任何商圈",
        retry: "重新載入商圈",
        fetchError: "無法載入這個縣市的夜市／商圈，請稍後再試",
      },
      stallNumber: {
        label: "攤位號碼（選填）",
        placeholder: "例如：A-12",
      },
      location: {
        label: "餐廳位置",
        help: "用於夜市 / 商圈探索與附近搜尋。請使用店面或攤位的實際座標。",
        useCurrent: "使用目前位置",
        locating: "定位中...",
        unsupported: "此瀏覽器不支援定位功能，請手動輸入座標",
        failure: "無法取得目前位置，請確認定位權限或手動輸入座標",
        latitudePlaceholder: "緯度，例如 24.147736",
        longitudePlaceholder: "經度，例如 120.673648",
        manual: "手動輸入座標",
      },
      subdomain: {
        label: "期望的網址 (選填)",
        placeholder: "yourrestaurant",
        available: "此網址可以使用",
        taken: "此網址已被使用",
        invalidFormat: "只能包含小寫字母、數字和連字符",
        emptyHint: "留空將自動生成",
        suggestionsLabel: "建議的替代網址：",
      },
      submitting: "提交中...",
      submit: "送出申請",
    },
    validation: {
      businessNameRequired: "請輸入餐廳名稱",
      contactNameRequired: "請輸入聯絡人姓名",
      emailRequired: "請輸入 Email",
      emailInvalid: "請輸入有效的 Email",
      phoneRequired: "請輸入聯絡電話",
      addressRequired: "請輸入店家地址",
      countryRequired: "請選擇國家",
      districtRequired: "請輸入鄉鎮市區",
      cityRequired: "請選擇縣市",
      latitudeRequired: "請輸入餐廳緯度",
      latitudeInvalid: "緯度需介於 -90 到 90 之間",
      longitudeRequired: "請輸入餐廳經度",
      longitudeInvalid: "經度需介於 -180 到 180 之間",
      subdomainInvalidFormat: "只能包含小寫字母、數字和連字符",
      subdomainTooShort: "至少需要 3 個字元",
      subdomainTaken: "此網址已被使用",
      tooShort: "至少需要 2 個字",
      phoneInvalid: "電話需為 8 到 20 個字元",
    },
    submitErrors: {
      rateLimited:
        "送出次數太多了。同一個網路每小時最多送出 5 次（送出失敗也會算），請等到下一個整點再試，或改用手機網路。",
      validation: "有資料不符合規定，請檢查每一格後再送出一次。",
      cityNotInCountry: "選擇的縣市不屬於這個國家，請重新選擇國家和縣市。",
      marketNotInCity: "選擇的夜市／商圈不屬於這個縣市，請重新選擇。",
      network: "網路連線有問題，請確認網路後再試一次。",
    },
    toast: {
      submitSuccess: "申請資料已提交",
      submitFailureFallback: "提交失敗，請稍後再試",
    },
    hint: "除了標示「選填」的欄位，其他都需要填寫。",
  },

  success: {
    title: "申請已送出！",
    subtitleLine1: "我們已收到您的店家加入申請。",
    subtitleLine2: "平台團隊審核通過後，會啟用您的帳號與系統資源。",
    summary: {
      copyApplicationId: "複製申請編號",
      title: "申請摘要",
      applicationId: "申請編號",
      tenantId: "租戶編號",
      businessName: "餐廳名稱",
      contactEmail: "聯絡 Email",
      plan: "選擇方案",
      status: "申請狀態",
      pendingReview: "等待平台審核",
    },
    nextSteps: {
      title: "接下來會發生什麼？",
      email: {
        title: "登入資訊",
        description:
          "核准後，平台會提供店主帳號與設定密碼連結。申請進度請以查詢連結查看。",
      },
      deploy: {
        title: "平台審核",
        description: "平台方會確認店家資料與方案，核准後即啟用平台代管資源。",
      },
      start: {
        title: "開始使用",
        description: "收到登入資訊後，您可以立即登入管理後台開始設定您的餐廳。",
      },
    },
    button: {
      goToAdmin: "前往管理後台",
      backHome: "返回首頁",
      viewStatus: "查看申請狀態",
    },
    statusLink: {
      savePrompt: "請保存此連結，這是查詢申請進度的唯一方式。",
      copy: "複製查詢連結",
      emailed:
        "我們已把查詢申請進度的連結寄到您的 Email。幾分鐘內沒收到的話，請看看垃圾郵件匣。",
    },
    contact: {
      prompt: "有任何問題？請聯繫",
    },
  },
  findApplication: {
    linkLabel: "找不到狀態連結？重新寄給我",
    title: "找回我的申請",
    subtitle: "輸入申請時填的 Email，我們會把申請狀態連結重新寄給您。",
    emailLabel: "聯絡 Email",
    submit: "寄送狀態連結",
    submitting: "寄送中...",
    sent: "如果這個 Email 有申請紀錄，狀態連結會在幾分鐘內寄到。之前的狀態連結會失效，請改用新的那一封。同一筆申請 15 分鐘內只會寄一次。",
    invalidEmail: "請輸入正確的 Email 格式",
    failed: "目前無法送出，請稍後再試。",
    backHome: "返回首頁",
  },

  status: {
    title: "申請狀態",
    subtitle: "查看您的店家申請最新審核進度。",
    loading: "正在載入申請狀態...",
    businessName: "餐廳名稱",
    currentStatus: "目前狀態",
    rejectionReason: "未核准原因",
    completedHint:
      "您的店家已開通。請用寄到 Email 的設定密碼連結（或平台人員提供的連結）設定密碼，再登入管理後台。連結 24 小時內有效；過期的話，請在登入頁點「忘記密碼」。",
    lastUpdated: "可使用重新整理查看最新進度。",
    refresh: "重新整理狀態",
    backHome: "返回首頁",
    error: {
      missingLink: "此申請狀態連結不完整。",
      invalidLink: "此申請狀態連結無效。",
      unavailable: "目前無法載入此申請，請稍後再試。",
    },
    labels: {
      pending: "等待審核",
      submitted: "等待審核",
      approved: "已核准",
      provisioning: "設定中",
      completed: "已啟用",
      rejected: "未核准",
    },
    steps: {
      submitted: "已送出申請",
      review: "平台審核",
      activation: "開通帳號",
    },
  },

  plans: {
    trial: "免費試用",
    standard: "標準版",
    professional: "專業版",
    enterprise: "企業版",
  },
};

export default zhTW;
