# 声音识别模块

复制同一目录下的 sound.js、sketch3-yamnet.js、sketch3-pcm-worklet.js、sound-worker.js。用 VS Code Live Preview 或 HTTPS 打开 sound-demo.html。首次加载需要联网获取 MediaPipe 和 YAMNet，麦克风样本在浏览器内处理。

## 最简用法

在 HTML 中加入以下内容。把输出数字的那一行换成你的绘图代码即可。

```html
<button id="start">开始</button><button id="stop">停止</button>
<output></output>
<script type="module">
import { createSound } from './sound.js';
const sound = createSound();
let frame;
function draw() {
  const audio = sound.read();
  document.querySelector('output').textContent = Math.round(audio.level * 100);
  frame = requestAnimationFrame(draw);
}
document.querySelector('#start').onclick = async () => {
  await sound.start();
  draw();
};
document.querySelector('#stop').onclick = async () => {
  cancelAnimationFrame(frame);
  await sound.stop();
};
</script>
```

## read() 返回值

每帧调用一次。模型约每 0.32 秒更新一次，第一段音频约需一秒。音高检测建议以每秒至少 30 帧读取。

- level 为两路平滑音量的较大值，适合任何声音。
- voiceLevel、guitarLevel、strumLevel 为人声、吉他、重扫弦的效果强度，范围 0–1。
- bands 为吉他低中高三个音区的强度数组，分界为 142 和 240 Hz。音区不等于实际弦号。
- voicePitchHz、guitarPitchHz 为单音估计值，无可靠结果时为 null。重叠声音可能影响读数。
- singing、speech 为人声输入的模型分数，范围 0–1。
- voiceRms、guitarRms 为对应麦克风的原始均方根音量，未启用的通道为 0。

## 输入与灵敏度

默认自动选择耳机麦和内建麦。单麦时两个识别器共用音频。只想开一支麦时使用 await sound.start({ guitar: '' })。从 sound.js 导入 microphones 后，await microphones() 可列出设备。授权后用 await sound.select('voice', deviceId) 或 await sound.select('guitar', deviceId) 切换，传空字符串关闭该路。结束时调用 await sound.stop()。

默认参数为 createSound({ songGate: 0.022, voiceGain: 2.2, guitarGate: 0.055, guitarGain: 2, strumGate: 0.11, loudRms: 0.023 })。voiceGain 控制已识别人声的增益，越高越灵敏。guitarGain 控制吉他读数增益，guitarGate 控制吉他分类门槛。其余三个参数控制歌唱、重扫弦分类与扫弦力度门槛，数值越高越严格。可传入 onError 处理运行错误，启动失败请捕获 start() 的异常。

Sketch3 专用界面在 sketch3-audio.js，喷流 40% 门槛和镜头留在 sketch3.js。新项目不需要这两个文件。

双麦模式下，duet 表示两路存在不同的突出频谱成分，且模型同时提供歌声或说话、吉他或扫弦证据。此时放宽两路门槛。它不输出分离的音轨。
