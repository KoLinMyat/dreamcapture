# DreamCapture (Windows)

Screen recorder, screenshot tool နဲ့ video trimmer။ အကုန်လုံး ကိုယ့်ကွန်ပျူတာထဲမှာပဲ အလုပ်လုပ်ပါတယ်၊ ဘယ် server ကိုမှ upload မလုပ်ပါဘူး။

## Download

[**Releases page**](https://github.com/KoLinMyat/dreamcapture/releases/latest) ကနေ download လုပ်ပါ (GitHub account မလိုပါဘူး)။

- `DreamCapture-Setup-*.exe` : install လုပ်ရန်
- `DreamCapture-Portable-*.exe` : install မလုပ်ဘဲ တန်းဖွင့်ရန်

App ကို code signing မလုပ်ရသေးလို့ Windows က "Windows protected your PC" ပြရင် **More info → Run anyway** ကို နှိပ်ပါ။

## ပါဝင်တာများ

- Screen / window record (30 သို့ 60 FPS)၊ mic + ကွန်ပျူတာအသံ၊ pause
- Screenshot + မြား၊ ဘောင်၊ highlight၊ စာ၊ နံပါတ်
- Video ဖြတ်၊ ဖျက်၊ undo၊ MP4 export
- မြန်မာ Auto Caption (offline)၊ စာပြင်၊ SRT ထုတ်၊ video ပေါ် စာတန်းထိုး

Caption က ၁၀၀% မမှန်ပါ။ English စကားလုံးတွေကို မြန်မာအသံထွက်နဲ့ ရေးတတ်ပြီး ပုဒ်ဖြတ် မပါပါ။ မတင်ခင် ပြန်စစ်ပါ။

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

- Auto zoom၊ sensitive info blur၊ region ရွေးရိုက်ခြင်း၊ webcam
- Caption ထဲက English စကားလုံး ပိုမှန်အောင်လုပ်ခြင်း
- Android app

## Development

```
npm ci
npm run model  # speech model ကို download (78 MB)
npm start      # app ကို run
npm test       # end-to-end test (Linux, xvfb)
npm run dist   # Windows installer
```

## Third-party

- Speech model: [freococo/myanmar_asr](https://huggingface.co/freococo/myanmar_asr) (Apache-2.0), ONNX export by [thura2](https://huggingface.co/thura2/freococo-myanmar-asr-onnx)
- [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT), [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0)

## License

[MIT](LICENSE)
