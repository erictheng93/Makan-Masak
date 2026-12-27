import type { Messages } from "../types";

const idID: Messages = {
  app: {
    footer: {
      copyright: "© 2026 MakanMasak. Semua hak dilindungi undang-undang.",
    },
    tagline: {
      platformHosted: "Dikelola Platform",
    },
  },
  apply: {
    form: {
      businessName: {
        label: "Nama Restoran",
        placeholder: "misalnya Dapur Kerajaan",
      },
      contactEmail: {
        label: "Surel",
        placeholder: "anda@email.com",
      },
      contactName: {
        label: "Nama Kontak",
        placeholder: "Namamu",
      },
      contactPhone: {
        label: "Telepon",
        placeholder: "+1-234-567-8900",
      },
      address: { label: "Alamat", placeholder: "misalnya Jalan Utama 1" },
      district: { label: "Distrik", placeholder: "misalnya Distrik Pusat" },
      country: {
        label: "Negara",
        placeholder: "Pilih negara",
        options: { TW: "Taiwan", MY: "Malaysia" },
      },
      city: { label: "Kota", placeholder: "Pilih kota" },
      market: {
        label: "Pasar atau kawasan bisnis",
        independent: "Saya toko independen di luar kawasan pasar",
        retry: "Coba muat pasar lagi",
        fetchError: "Pasar untuk kota ini tidak dapat dimuat. Coba lagi.",
      },
      stallNumber: {
        label: "Nomor kios (opsional)",
        placeholder: "misalnya A-12",
      },
      location: {
        failure:
          "Tidak dapat memperoleh lokasi Anda saat ini. Periksa izin lokasi atau masukkan koordinat secara manual.",
        help: "Digunakan untuk penemuan pasar malam / distrik dan pencarian terdekat. Gunakan koordinat etalase atau kios sebenarnya.",
        label: "Lokasi Restoran",
        latitudePlaceholder: "Lintang, mis. 24.147736",
        locating: "Menemukan...",
        longitudePlaceholder: "Bujur, mis. 120.673648",
        unsupported:
          "Browser ini tidak mendukung geolokasi. Masukkan koordinat secara manual.",
        useCurrent: "Gunakan Lokasi Saat Ini",
        manual: "Masukkan koordinat secara manual",
      },
      submit: "Kirim pengajuan",
      subdomain: {
        available: "URL ini tersedia",
        emptyHint: "Biarkan kosong untuk menghasilkan secara otomatis",
        invalidFormat:
          "Hanya huruf kecil, angka, dan tanda hubung yang diperbolehkan",
        label: "URL yang diinginkan (Opsional)",
        placeholder: "restoran Anda",
        suggestionsLabel: "Alternatif yang disarankan:",
        taken: "URL ini sudah dipakai",
      },
      submitting: "Mengirimkan...",
    },
    title: "Formulir Aplikasi",
    submitErrors: {
      rateLimited:
        "Terlalu banyak pengiriman. Setiap jaringan dapat mengirim 5 kali per jam (percobaan gagal ikut dihitung). Silakan coba lagi setelah jam berikutnya, atau gunakan data seluler.",
      validation:
        "Beberapa data tidak valid. Periksa setiap kolom lalu kirim lagi.",
      cityNotInCountry:
        "Kota yang dipilih tidak berada di negara ini. Silakan pilih negara dan kota lagi.",
      marketNotInCity:
        "Pasar yang dipilih tidak berada di kota ini. Silakan pilih lagi.",
      network: "Masalah koneksi. Periksa jaringan Anda lalu coba lagi.",
    },
    toast: {
      submitFailureFallback: "Pengiriman gagal. Silakan coba lagi nanti.",
      submitSuccess: "Permohonan diajukan",
    },
    validation: {
      businessNameRequired: "Silakan masukkan nama restoran",
      contactNameRequired: "Silakan masukkan nama kontak",
      emailInvalid: "Silakan masukkan email yang valid",
      emailRequired: "Silakan masukkan email",
      latitudeInvalid: "Lintang harus antara -90 dan 90",
      latitudeRequired: "Silakan masukkan garis lintang restoran",
      longitudeInvalid: "Garis bujur harus antara -180 dan 180",
      longitudeRequired: "Silakan masukkan garis bujur restoran",
      phoneRequired: "Silakan masukkan nomor telepon",
      addressRequired: "Silakan masukkan alamat",
      countryRequired: "Silakan pilih negara",
      districtRequired: "Silakan masukkan distrik",
      cityRequired: "Silakan pilih kota",
      subdomainInvalidFormat:
        "Hanya huruf kecil, angka, dan tanda hubung yang diperbolehkan",
      subdomainTaken: "URL ini sudah dipakai",
      tooShort: "Minimal 2 karakter",
      phoneInvalid: "Nomor telepon harus 8 sampai 20 karakter",
      subdomainTooShort: "Minimal harus 3 karakter",
    },
    hint: "Semua kolom wajib diisi kecuali yang ditandai opsional.",
  },
  common: {
    back: "Kembali",
    cancel: "Batalkan",
    loading: "Memuat...",
    submit: "Kirim",
    toast: {
      copiedToClipboard: "Disalin ke papan klip",
    },
  },
  pageTitle: {
    home: "Ajukan buka toko",
    apply: "Formulir pengajuan",
    success: "Pengajuan terkirim",
    findApplication: "Cari pengajuan saya",
    status: "Status pengajuan",
    default: "Pengajuan Toko MakanMasak",
  },

  home: {
    tour: {
      title: "Dari pesanan sampai ke meja, sekilas",
      subtitle:
        "Ini adalah tampilan asli sistem, dengan toko dan pesanan contoh.",
      tryDemo: "Coba restoran demo",
      tryDemoHint:
        "Buka di ponsel Anda, seperti tamu yang memindai kode. Tidak ada pesanan yang benar-benar dikirim.",
      steps: {
        order: {
          title: "Tamu memesan dengan memindai",
          description:
            "Tamu memindai kode QR di meja dan memesan dari menu bergambar. Tanpa perlu mengunduh aplikasi.",
          alt: "Layar pemesanan di ponsel tamu",
        },
        kitchen: {
          title: "Dapur langsung menerima",
          description:
            "Pesanan langsung muncul di tablet dapur, diurutkan menjadi menunggu, dimasak, dan siap.",
          alt: "Papan pesanan di tablet dapur",
        },
        tracking: {
          title: "Tamu bisa memantau",
          description:
            "Setiap langkah langsung diperbarui di ponsel tamu, jadi tidak perlu bertanya apakah sudah siap.",
          alt: "Progres pesanan di ponsel tamu",
        },
        dashboard: {
          title: "Pemilik melihat pendapatan",
          description:
            "Penjualan hari ini, jumlah pesanan, dan meja yang masih menunggu, semuanya dalam satu layar.",
          alt: "Ringkasan pemilik di dasbor admin",
        },
      },
    },
    cta: {
      button: "Mulai Aplikasi",
      subtitle:
        "Isi formulir pengajuan dan tim kami akan menghubungi Anda setelah ditinjau.",
      title: "Siap Memulai?",
    },
    features: {
      assisted: {
        description:
          "Tim kami meninjau pengajuan Anda, mengaktifkan akun, dan memandu penyiapan toko",
        title: "Aktivasi Dibantu",
      },
      hosted: {
        description:
          "Kami menjalankan sistem untuk Anda — tanpa server yang perlu disiapkan atau dirawat",
        title: "Dikelola Platform",
      },
      secure: {
        description:
          "Dibangun di jaringan edge global Cloudflare dengan keamanan tingkat perusahaan.",
        title: "Aman & Andal",
      },
    },
    hero: {
      ctaApply: "Lamar Sekarang",
      ctaTour: "Lihat cara kerjanya",
      subtitle:
        "Dikelola Platform · Data Aman · Ditinjau dan Diaktifkan oleh Tim Kami",
      titleLine1: "Bangun Restoran Anda",
      titleLine2: "Sistem Manajemen Khusus",
    },
  },
  plans: {
    enterprise: "Perusahaan",
    professional: "Profesional",
    standard: "Standar",
    trial: "Uji coba gratis",
  },
  success: {
    button: {
      backHome: "Kembali ke Rumah",
      viewStatus: "Lihat Status Aplikasi",
      goToAdmin: "Buka Dasbor Admin",
    },
    statusLink: {
      savePrompt:
        "Simpan tautan ini. Ini satu-satunya cara untuk memeriksa progres aplikasi Anda.",
      copy: "Salin tautan status",
      emailed:
        "Kami telah mengirim tautan untuk memantau pendaftaran Anda ke email Anda. Jika belum masuk dalam beberapa menit, periksa folder spam.",
    },
    contact: {
      prompt: "Ada pertanyaan? Kontak",
    },
    nextSteps: {
      deploy: {
        description:
          "Sistem khusus Anda sedang diterapkan, biasanya dalam beberapa menit. Detail login akan dikirim jika sudah siap.",
        title: "Penerapan Sistem",
      },
      email: {
        description:
          "Setelah disetujui, platform akan memberikan akun pemilik dan tautan untuk mengatur kata sandi. Gunakan tautan status untuk memantau pengajuan Anda.",
        title: "Informasi Login",
      },
      start: {
        description:
          "Setelah Anda menerima detail login, Anda dapat segera mengakses dasbor admin dan mulai mengonfigurasi restoran Anda.",
        title: "Memulai",
      },
      title: "Apa yang Terjadi Selanjutnya?",
    },
    subtitleLine1: "Kami telah menerima aplikasi restoran Anda.",
    subtitleLine2:
      "Setelah ditinjau platform, kami akan mengaktifkan akun dan sumber daya hosting Anda.",
    summary: {
      copyApplicationId: "Salin ID pengajuan",
      applicationId: "ID Aplikasi",
      businessName: "Nama Restoran",
      contactEmail: "Hubungi Email",
      plan: "Paket yang Dipilih",
      tenantId: "ID Penyewa",
      status: "Status Aplikasi",
      pendingReview: "Menunggu Tinjauan Platform",
      title: "Ringkasan Aplikasi",
    },
    title: "Aplikasi Dikirim!",
  },
  findApplication: {
    linkLabel: "Tidak menemukan tautan status? Kirim ulang",
    title: "Cari pendaftaran saya",
    subtitle:
      "Masukkan email yang Anda gunakan saat mendaftar dan kami akan mengirim ulang tautan status pendaftaran Anda.",
    emailLabel: "Email kontak",
    submit: "Kirim tautan status",
    submitting: "Mengirim...",
    sent: "Jika email ini memiliki pendaftaran, tautan statusnya akan tiba dalam beberapa menit. Tautan status sebelumnya tidak berlaku lagi, jadi gunakan email terbaru. Kami mengirim paling banyak satu tautan per pendaftaran setiap 15 menit.",
    invalidEmail: "Masukkan alamat email yang valid",
    failed: "Kami tidak dapat mengirimnya sekarang. Silakan coba lagi nanti.",
    backHome: "Kembali ke beranda",
  },

  status: {
    title: "Status Aplikasi",
    subtitle: "Periksa status peninjauan terbaru aplikasi restoran Anda.",
    loading: "Memuat status aplikasi...",
    businessName: "Nama Restoran",
    currentStatus: "Status Saat Ini",
    rejectionReason: "Alasan Penolakan",
    completedHint:
      'Toko Anda sudah aktif. Atur kata sandi dengan tautan yang dikirim ke email Anda (atau yang diberikan tim platform), lalu masuk ke dasbor admin. Tautan berlaku 24 jam; jika sudah kedaluwarsa, gunakan "Lupa kata sandi" di halaman masuk.',
    lastUpdated: "Segarkan untuk memeriksa pembaruan terbaru.",
    refresh: "Segarkan Status",
    backHome: "Kembali ke Rumah",
    error: {
      missingLink: "Tautan status ini tidak lengkap.",
      invalidLink: "Tautan status ini tidak valid.",
      unavailable:
        "Kami tidak dapat memuat aplikasi ini. Silakan coba lagi nanti.",
    },
    labels: {
      pending: "Menunggu Tinjauan",
      submitted: "Menunggu Tinjauan",
      approved: "Disetujui",
      provisioning: "Sedang Disiapkan",
      completed: "Diaktifkan",
      rejected: "Tidak Disetujui",
    },
    steps: {
      submitted: "Permohonan terkirim",
      review: "Peninjauan platform",
      activation: "Aktivasi akun",
    },
  },
};

export default idID;
