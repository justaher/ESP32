// Mô hình tòa nhà (bệnh viện / khách sạn): mỗi tầng 1 tủ điện, tủ tổng MSB ở tầng hầm cấp cho cả tòa nhà.
// Master + server đặt ở phòng kỹ thuật. Bản vẽ: Ban_ve/Tu_tong, Ban_ve/Tu_1, Ban_ve/Tu_2.
export const cabinets = [
  {
    id: "cabinet-main",
    name: "Tủ tổng MSB – RCCB tổng tòa nhà",
    location: "LoRa 434 MHz · tầng hầm",
    description: "RCCB 4P 40 A 30 mA cắt toàn bộ tòa nhà, PZEM đo tổng, trạng thái cầu dao qua tiếp điểm iOF/iSD, chống sét SPD",
  },
  {
    id: "cabinet-1",
    name: "Tủ tầng 1 – Chiếu sáng & quạt",
    location: "ESP-NOW 2,4 GHz",
    description: "2 đèn, 2 quạt, PZEM đo tổng tủ sau MCB Q1",
  },
  {
    id: "cabinet-2",
    name: "Tủ tầng 2 – Điều hòa gió tươi RTU",
    location: "LoRa 434 MHz",
    description: "PZEM đo tổng tủ, MAN/AUTO cho cụm làm lạnh (K1) và quạt hút M5 (K2), cửa gió motor bước",
  },
];
// Test/simulator examples only. Live devices are registered in Firestore, never seeded automatically.
export const exampleDevices = [
  {
    id: "light-a",
    cabinetId: "cabinet-1",
    name: "MCB tổng",
    type: "light",
    ratedPowerW: 3000,
  },
  {
    id: "light-b",
    cabinetId: "cabinet-1",
    name: "Chiếu sáng khu B",
    type: "light",
    ratedPowerW: 3000,
  },
  {
    id: "fan-1",
    cabinetId: "cabinet-1",
    name: "Quạt thông gió 01",
    type: "fan",
    ratedPowerW: 1500,
  },
  {
    id: "pump-1",
    cabinetId: "cabinet-2",
    name: "Máy bơm tuần hoàn",
    type: "pump",
    ratedPowerW: 5000,
  },
  {
    id: "fan-2",
    cabinetId: "cabinet-2",
    name: "Quạt hút công nghiệp",
    type: "fan",
    ratedPowerW: 3000,
  },
  {
    id: "motor-1",
    cabinetId: "cabinet-2",
    name: "Động cơ băng tải",
    type: "motor",
    ratedPowerW: 4000,
  },
].map((d) => ({
  ...d,
  thresholds: {
    minVoltage: 200,
    maxVoltage: 250,
    maxCurrent: 25,
    maxTemperature: 70,
  },
}));
// Default: single-phase 230 V sensors. Adjust ratings/thresholds to actual equipment before connecting.
