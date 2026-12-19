(() => {
  if (location.origin !== 'https://bigpictureschool.com' ||
      [navigator.doNotTrack, window.doNotTrack, navigator.msDoNotTrack].some(v => ['1','yes'].includes(String(v))) ||
      window.umami || document.querySelector('script[data-website-id]')) return;
  const tracker = document.createElement('script');
  tracker.dataset.websiteId = 'dc6a8a8e-a19f-4cf8-b5c5-d92566f8617b';
  tracker.src = '/analytics/script.js';
  tracker.dataset.hostUrl = location.origin + '/analytics';
  tracker.dataset.doNotTrack = tracker.dataset.excludeSearch = tracker.dataset.excludeHash = 'true';
  tracker.referrerPolicy = 'no-referrer';
  document.head.appendChild(tracker);
})();
