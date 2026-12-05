/**
 * Synthetic rows in OsintCat's raw shapes for "Coba data contoh". Every person, password and number here
 * is invented; the domain uses the reserved .example TLD (RFC 2606).
 */
export const DEMO_DOMAIN = "instansi.example";

export function demoRows(): { breach: unknown[]; stealer: unknown[] } {
  return {
    breach: [
      { email: "budi.santoso@instansi.example", password: "Instansi2024!", name: "Budi Santoso", phone: "+62 812-1111-2222", source_db: "Portal Instansi Example 2024", date: "2024-03-10" },
      { email: "sari.dewi@instansi.example", password: "Instansi2024!", name: "Sari Dewi", source_db: "TokoDaring 2023", date: "2023-08-01" },
      { Email: "Agus.Pratama@instansi.example", Password: "Instansi2024!", source_db: "ForumKomunitas 2022", date: "2022-11-20" },
      { email: "helpdesk@instansi.example", password: "helpdesk123", source_db: "Portal Instansi Example 2024", date: "2024-03-10" },
      { email: "rina.wulandari@instansi.example", hash: "5f4dcc3b5aa765d61d8327deb882cf99", name: "Rina Wulandari", source_db: "AplikasiLama 2021", date: "2021-06-15" },
      { email: "dedi.kurniawan@instansi.example", password_hash: "$2b$12$Q9eJm0zX1bR6c8V2nL4sOe3T7yU5iP0aS9dF1gH2jK3lZ4xC5vB6n", source_db: "LayananAwan 2024", date: "2024-01-05" },
      { email: "maya.putri@instansi.example", name: "Maya Putri", phone: "081377778888", address: "Jl. Contoh No. 1, Kota Contoh", dob: "1992-02-29", source_db: "DataPelanggan 2022", date: "2022-05-09" },
      { email: "joko.susilo@instansi.example", first_name: "Joko", last_name: "Susilo", nik: "3201010101010001", city: "Kota Contoh", lastip: "203.0.113.7", source_db: "DataPelanggan 2022", date: "2022-05-09" },
      { email: "orang.lain@gmail.com", password: "abcdef123", source_db: "TokoDaring 2023" },
    ],
    stealer: [
      { url: "https://mail.instansi.example/login?session=abc123", login: "budi.santoso@instansi.example", password: "Budi#Mail2025", date: "2025-10-14" },
      "https://vpn.instansi.example/remote/login:fajar.nugroho@instansi.example:Fajar!Vpn77",
      { url: "https://sso.instansi.example/", login: "lina.marlina", password: "Lina2025sso", date: "2025-09-30" },
      { url: "https://facebook.com/login", login: "someone@yahoo.com", password: "x123456" },
    ],
  };
}
