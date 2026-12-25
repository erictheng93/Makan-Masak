import common from "@makanmasak/i18n/locales/id-ID/common.json";
import customer from "@makanmasak/i18n/locales/id-ID/customer.json";
export const waitingListIdId = {
  orderAttempt: {
    earlierPlaced: "Pesanan Anda sebelumnya sudah berhasil dikirim.",
    earlierPlacedCartKept:
      "Pesanan Anda sebelumnya sudah berhasil dikirim. Hidangan yang Anda tambahkan setelahnya masih ada di keranjang; silakan pesan secara terpisah.",
    cancelPaidRequiresStaff:
      "Pesanan ini sudah dibayar. Silakan minta staf untuk membatalkannya.",
  },
  pwa: {
    installTitle: "Pasang MakanMasak",
    installDescription: "Buka menu dan pantau pesanan dari layar utama.",
    installAction: "Pasang App",
  },
  customerNavigation: { vendors: "Gerai", maps: "Peta", flashlight: "Senter" },
  customizationLimits: {
    decrease: "Kurangi",
    increase: "Tambah",
    maxSelections: "Pilih maksimal {count}",
  },
  waitingList: {
    minutesShort: "{minutes} mnt",
    status: {
      waiting: "Menunggu",
      called: "Dipanggil",
      confirmed: "Kedatangan dikonfirmasi",
      seated: "Sudah duduk",
      cancelled: "Dibatalkan",
      expired: "Kedaluwarsa",
      no_show: "Tidak datang",
      unknown: "Status tidak diketahui",
    },
    form: {
      name: "Nama",
      namePlaceholder: "Nama Anda",
      phone: "Telepon",
      phonePlaceholder: "0912 345 678",
      partySize: "Jumlah orang",
      partySizeOption: "{size} orang",
      notes: "Catatan",
      notesPlaceholder: "Permintaan tambahan (opsional)",
      addNotes: "Tambah catatan",
    },
    join: {
      title: "Gabung daftar tunggu",
      subtitle: "Ambil nomor dan pantau status meja Anda.",
      submit: "Ambil nomor",
      lookup: "Sudah punya nomor? Cari dengan telepon",
      history: "Nomor saya sebelumnya",
      nowWaiting: "Sedang menunggu",
      estimatedWait: "Perkiraan tunggu",
      partiesWaiting: "{count} rombongan menunggu",
      waitAbout: "Sekitar {minutes} menit",
      submitting: "Mengambil nomor...",
      pushUnavailable:
        "Notifikasi push belum tersedia. Tetap di halaman ini atau cari nomor Anda dengan telepon.",
    },
    history: {
      title: "Riwayat antrian",
      subtitle: "Cari tiket antrian terbaru dengan nomor telepon.",
      submit: "Muat riwayat",
      loading: "Memuat...",
      empty: "Riwayat antrian tidak ditemukan.",
      loadFailed: "Tidak dapat memuat riwayat antrian.",
      partySummary: "{size} tamu",
      openTicket: "Buka tiket",
      emptyHint: "Nomor yang diambil dengan telepon ini muncul di sini.",
    },
    ticket: {
      title: "Tiket tunggu saya",
      loading: "Memuat tiket",
      queueNumber: "Nomor antrian",
      partiesAhead: "Kelompok di depan",
      estimatedWait: "Perkiraan tunggu",
      confirmArrival: "Konfirmasi kedatangan",
      preOrder: "Pesan lebih dulu",
      cancel: "Batalkan tiket",
      keep: "Simpan nomor",
      cancelAnyway: "Tetap batalkan",
      paidPreOrderNotice:
        "Pesanan awalmu sudah dibayar. Membatalkan tiket tidak membatalkan makanan dan uang tidak otomatis dikembalikan. Hubungi staf.",
      rejoin: "Ambil nomor baru",
      backHome: "Kembali ke beranda",
      aheadCount: "{count} rombongan di depan",
      nextUp: "Anda berikutnya",
      smsHint:
        "Saat giliran Anda, kami kirim SMS ke {phone}. Halaman ini juga diperbarui sendiri.",
      calledTitle: "Giliran Anda",
      calledTable: "Silakan ke meja {table}",
      calledUntil: "Konfirmasi kedatangan sebelum {time}",
      confirmedHint: "Kedatangan dikonfirmasi. Tunjukkan nomor Anda ke staf.",
      cancelMessage:
        "Nomor ini akan dilepas. Untuk antre lagi Anda perlu nomor baru.",
      ended: {
        seated: "Anda sudah duduk. Selamat menikmati.",
        cancelled:
          "Nomor ini sudah dibatalkan. Ambil nomor baru untuk antre lagi.",
        expired: "Waktu tahan habis, nomor tidak berlaku. Ambil nomor baru.",
        no_show:
          "Anda tidak ada saat dipanggil, nomor hangus. Ambil nomor baru.",
      },
    },
    errors: {
      invalidPhone: "Masukkan nomor ponsel Taiwan yang diawali 09.",
      rateLimited:
        "Terlalu banyak permintaan antrean dari koneksi ini. Coba lagi nanti, atau minta staf mendaftarkanmu.",
      joinFailed: "Tidak dapat bergabung dalam antrian. Coba lagi.",
      lookupFailed: "Tidak ada tiket aktif untuk nomor telepon ini.",
      ticketLoadFailed: "Tidak dapat memuat tiket ini.",
      cancelFailed: "Tidak dapat membatalkan tiket ini.",
      confirmFailed: "Tidak dapat mengonfirmasi kedatangan.",
      estimateFailed: "Tidak dapat memperbarui estimasi waktu tunggu.",
      nameRequired: "Masukkan nama Anda.",
      ticketLoadHint: "Periksa koneksi lalu coba lagi.",
      refreshFailed: "Belum bisa diperbarui. Kami akan coba lagi.",
    },
  },
};

export default { ...common, ...customer, ...waitingListIdId };
