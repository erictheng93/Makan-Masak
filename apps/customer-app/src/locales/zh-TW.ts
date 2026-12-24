import common from "@makanmasak/i18n/locales/zh-TW/common.json";
import customer from "@makanmasak/i18n/locales/zh-TW/customer.json";
export const waitingListZhTw = {
  orderAttempt: {
    earlierPlaced: "您先前的訂單已成功送出。",
    earlierPlacedCartKept:
      "您先前的訂單已成功送出。之後加點的餐點仍保留在購物車，請另外下單。",
    cancelPaidRequiresStaff: "此訂單已付款，請洽店員取消。",
  },
  pwa: {
    installTitle: "安裝 MakanMasak",
    installDescription: "從主畫面快速開啟菜單並追蹤訂單。",
    installAction: "安裝 App",
  },
  customerNavigation: { vendors: "攤位", maps: "地圖", flashlight: "閃光燈" },
  customizationLimits: {
    decrease: "減少",
    increase: "增加",
    maxSelections: "最多選 {count} 項",
  },
  waitingList: {
    minutesShort: "{minutes} 分",
    status: {
      waiting: "候位中",
      called: "已叫號",
      confirmed: "已確認抵達",
      seated: "已入座",
      cancelled: "已取消",
      expired: "已逾時",
      no_show: "未到",
      unknown: "未知狀態",
    },
    form: {
      name: "姓名",
      namePlaceholder: "請輸入姓名",
      phone: "手機號碼",
      phonePlaceholder: "0912 345 678",
      partySize: "用餐人數",
      partySizeOption: "{size} 位",
      notes: "備註",
      notesPlaceholder: "可填寫特殊需求",
    },
    join: {
      title: "加入候位",
      subtitle: "先取號，隨時查看候位狀態。",
      submit: "加入排隊",
      lookup: "用手機查詢號碼",
      history: "查看歷史紀錄",
      nowWaiting: "目前候位",
      estimatedWait: "預估等待",
    },
    history: {
      title: "候位歷史紀錄",
      subtitle: "用手機號碼查詢近期候位紀錄。",
      submit: "載入歷史紀錄",
      loading: "載入中...",
      empty: "查無候位歷史紀錄。",
      loadFailed: "無法載入候位歷史紀錄。",
      partySummary: "{size} 位",
      openTicket: "查看號碼",
    },
    ticket: {
      title: "我的候位號碼",
      loading: "正在載入號碼",
      queueNumber: "候位號碼",
      partiesAhead: "前方組數",
      estimatedWait: "預估等待",
      confirmArrival: "確認已抵達",
      preOrder: "先點餐",
      cancel: "取消候位",
      cancelAnyway: "仍要取消候位",
      paidPreOrderNotice:
        "您預點的餐已付款。取消候位不會取消餐點，也不會自動退款，請洽店員處理。",
      rejoin: "重新取號",
      backHome: "回首頁",
    },
    errors: {
      invalidPhone: "請輸入 09 開頭的台灣手機號碼。",
      rateLimited: "此網路加入候位的次數過多，請稍後再試，或直接向店員登記。",
      joinFailed: "目前無法加入候位，請稍後再試。",
      lookupFailed: "查無此手機號碼的有效候位。",
      ticketLoadFailed: "無法載入候位號碼。",
      cancelFailed: "無法取消候位。",
      confirmFailed: "無法確認抵達。",
      estimateFailed: "無法更新預估等待時間。",
    },
  },
};

export default { ...common, ...customer, ...waitingListZhTw };
