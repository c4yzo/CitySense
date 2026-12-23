# CitySense Citizen App

Flutter mobile client for CitySense.

## Connecting a Physical Android Device to the Local Backend

1. **Start the Express backend** (it binds to `0.0.0.0:5000` and prints your current LAN URLs):
   ```bash
   cd ../backend
   npm start
   ```
2. **Find your laptop's current LAN IP** (if not read from the server startup log):
   - **Linux**: `hostname -I` or `ip -4 addr show | grep inet`
   - **macOS**: `ipconfig getifaddr en0`
   - **Windows**: `ipconfig` (look for `IPv4 Address` under your Wi-Fi adapter)
3. **Launch Flutter with your current LAN IP** (both laptop and phone must be on the same Wi-Fi network):
   ```bash
   cd citizen_app
   flutter run --dart-define=LAN_HOST=<current-laptop-ip>
   ```
4. **Alternative via USB cable** (if Wi-Fi blocks device-to-device traffic):
   ```bash
   adb reverse tcp:5000 tcp:5000
   flutter run
   ```
5. **Android Emulator**:
   ```bash
   flutter run --dart-define=USE_EMULATOR=true
   ```
