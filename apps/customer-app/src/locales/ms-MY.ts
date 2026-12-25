import common from "@makanmasak/i18n/locales/ms-MY/common.json";
import customer from "@makanmasak/i18n/locales/ms-MY/customer.json";
export const waitingListMsMy = {
  orderAttempt: {
    earlierPlaced: "Pesanan anda sebelum ini telah berjaya dihantar.",
    earlierPlacedCartKept:
      "Pesanan anda sebelum ini telah berjaya dihantar. Hidangan yang anda tambah kemudian masih dalam troli; sila pesan secara berasingan.",
    cancelPaidRequiresStaff:
      "Pesanan ini sudah dibayar. Sila minta kakitangan membatalkannya.",
  },
  pwa: {
    installTitle: "Pasang MakanMasak",
    installDescription: "Buka menu dan ikuti pesanan dari skrin utama anda.",
    installAction: "Pasang App",
  },
  customerNavigation: {
    vendors: "Gerai",
    maps: "Peta",
    flashlight: "Lampu suluh",
  },
  customizationLimits: {
    decrease: "Kurangkan",
    increase: "Tambah",
    maxSelections: "Pilih sehingga {count}",
  },
  waitingList: {
    minutesShort: "{minutes} min",
    status: {
      waiting: "Menunggu",
      called: "Dipanggil",
      confirmed: "Ketibaan disahkan",
      seated: "Sudah duduk",
      cancelled: "Dibatalkan",
      expired: "Tamat tempoh",
      no_show: "Tidak hadir",
      unknown: "Status tidak diketahui",
    },
    form: {
      name: "Nama",
      namePlaceholder: "Nama anda",
      phone: "Telefon",
      phonePlaceholder: "0912 345 678",
      partySize: "Bilangan tetamu",
      partySizeOption: "{size} orang",
      notes: "Catatan",
      notesPlaceholder: "Permintaan tambahan (pilihan)",
      addNotes: "Tambah nota",
    },
    join: {
      title: "Sertai senarai menunggu",
      subtitle: "Ambil nombor dan jejaki status meja anda.",
      submit: "Ambil nombor",
      lookup: "Sudah ada nombor? Cari dengan telefon",
      history: "Nombor saya sebelum ini",
      nowWaiting: "Sedang menunggu",
      estimatedWait: "Anggaran menunggu",
      partiesWaiting: "{count} kumpulan menunggu",
      waitAbout: "Kira-kira {minutes} minit",
      submitting: "Mengambil nombor...",
      pushUnavailable:
        "Pemberitahuan tolak belum tersedia. Kekal di halaman ini atau cari nombor anda dengan telefon.",
    },
    history: {
      title: "Sejarah giliran",
      subtitle: "Cari tiket giliran terkini dengan nombor telefon.",
      submit: "Muat sejarah",
      loading: "Memuatkan...",
      empty: "Tiada sejarah giliran dijumpai.",
      loadFailed: "Tidak dapat memuatkan sejarah giliran.",
      partySummary: "{size} tetamu",
      openTicket: "Buka tiket",
      emptyHint: "Nombor yang diambil dengan telefon ini dipaparkan di sini.",
    },
    ticket: {
      title: "Tiket menunggu saya",
      loading: "Memuat tiket",
      queueNumber: "Nombor giliran",
      partiesAhead: "Kumpulan di hadapan",
      estimatedWait: "Anggaran menunggu",
      confirmArrival: "Sahkan ketibaan",
      preOrder: "Pesan awal",
      cancel: "Batal tiket",
      keep: "Kekalkan nombor",
      cancelAnyway: "Tetap batalkan",
      paidPreOrderNotice:
        "Pesanan awal anda sudah dibayar. Membatalkan tiket tidak membatalkan makanan dan wang tidak dipulangkan secara automatik. Sila hubungi staf.",
      rejoin: "Ambil nombor baru",
      backHome: "Kembali ke laman utama",
      aheadCount: "{count} kumpulan di hadapan",
      nextUp: "Anda seterusnya",
      smsHint:
        "Apabila giliran anda, kami akan hantar SMS ke {phone}. Halaman ini juga dikemas kini sendiri.",
      calledTitle: "Giliran anda",
      calledTable: "Sila ke meja {table}",
      calledUntil: "Sahkan ketibaan sebelum {time}",
      confirmedHint:
        "Ketibaan disahkan. Tunjukkan nombor anda kepada kakitangan.",
      cancelMessage:
        "Nombor ini akan dilepaskan. Untuk beratur semula anda perlu nombor baharu.",
      ended: {
        seated: "Anda sudah duduk. Selamat menjamu selera.",
        cancelled:
          "Nombor ini telah dibatalkan. Ambil nombor baharu untuk beratur semula.",
        expired: "Masa simpanan tamat, nombor tidak sah. Ambil nombor baharu.",
        no_show:
          "Anda tiada semasa dipanggil, nombor dibatalkan. Ambil nombor baharu.",
      },
    },
    errors: {
      invalidPhone: "Masukkan nombor mudah alih Taiwan bermula dengan 09.",
      rateLimited:
        "Terlalu banyak permintaan senarai menunggu daripada sambungan ini. Cuba lagi nanti, atau minta staf daftarkan anda.",
      joinFailed: "Tidak dapat menyertai giliran. Sila cuba lagi.",
      lookupFailed: "Tiada tiket aktif dijumpai untuk nombor telefon ini.",
      ticketLoadFailed: "Tidak dapat memuat tiket ini.",
      cancelFailed: "Tidak dapat membatalkan tiket ini.",
      confirmFailed: "Tidak dapat mengesahkan ketibaan.",
      estimateFailed: "Tidak dapat mengemas kini anggaran masa menunggu.",
      nameRequired: "Masukkan nama anda.",
      ticketLoadHint: "Semak sambungan dan cuba lagi.",
      refreshFailed: "Tidak dapat kemas kini sekarang. Kami akan cuba lagi.",
    },
  },
};

export default { ...common, ...customer, ...waitingListMsMy };
