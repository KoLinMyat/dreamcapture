# DreamCapture (Windows)

Screen recorder, screenshot tool နဲ့ video trimmer။ အကုန်လုံး ကိုယ့်ကွန်ပျူတာထဲမှာပဲ အလုပ်လုပ်ပါတယ်၊ ဘယ် server ကိုမှ upload မလုပ်ပါဘူး။

## Download

1. GitHub မှာ **Actions** tab ကိုဖွင့်ပြီး နောက်ဆုံး အောင်မြင်တဲ့ **Build Windows app** run ကို နှိပ်ပါ။
2. အောက်ဆုံး **Artifacts** က `DreamCapture-Windows` ကို download လုပ်ပြီး zip ဖြည်ပါ။
3. `DreamCapture-Setup-*.exe` (install) သို့မဟုတ် `DreamCapture-Portable-*.exe` (တန်းဖွင့်) ကို run ပါ။

App ကို code signing မလုပ်ရသေးလို့ Windows က "Windows protected your PC" ပြရင် **More info → Run anyway** ကို နှိပ်ပါ။

## v0.1 မှာ ပါတာ

- Screen / window record (30 သို့ 60 FPS)၊ mic + ကွန်ပျူတာအသံ၊ pause
- Screenshot + မြား၊ ဘောင်၊ highlight၊ စာ၊ နံပါတ်
- Video ဖြတ်၊ ဖျက်၊ undo၊ MP4 export

| Shortcut | လုပ်ဆောင်ချက် |
| --- | --- |
| Ctrl+Shift+R | Record စ / ရပ် |
| Ctrl+Shift+S | Screenshot |
| Ctrl+B | Playhead နေရာမှာ ဖြတ် |
| Delete | ရွေးထားတဲ့အပိုင်း ဖျက် / ပြန်ထည့် |
| Ctrl+Z | Undo |
| Space | Play / Pause |

ဖိုင်တွေက `Videos\DreamCapture` ထဲမှာ သိမ်းပါတယ်။

## နောက်ထပ် လုပ်ရန်

- v0.2: မြန်မာ Auto Caption၊ auto zoom၊ sensitive info blur၊ region ရွေးရိုက်ခြင်း၊ webcam
- Android app

## Development

```
npm ci
npm start      # app ကို run
npm test       # end-to-end test (Linux, xvfb)
npm run dist   # Windows installer
```
