
const express = require("express");
const app = express();

app.use(express.json());
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD;

app.get("/api/status", (req, res) => {
  res.json({
    server: "running",
    bots: {
      Llief: "Belum terhubung",
      Stranders: "Belum terhubung",
      Sulie: "Belum terhubung"
    }
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Dashboard berjalan di port ${PORT}`);
});
