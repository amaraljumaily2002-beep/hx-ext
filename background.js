// يفحص كل دقيقة إن تغيّر build.txt (بعد git pull) ثم يعيد تحميل الإضافة تلقائياً
const check = async () => {
  try {
    const t = await (await fetch(chrome.runtime.getURL('build.txt'), { cache: 'no-store' })).text();
    const { b } = await chrome.storage.local.get('b');
    if (b === undefined) return chrome.storage.local.set({ b: t });
    if (b !== t) { await chrome.storage.local.set({ b: t }); chrome.runtime.reload(); }
  } catch (e) {}
};
chrome.alarms.create('chk', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(check);
chrome.runtime.onStartup.addListener(check);
