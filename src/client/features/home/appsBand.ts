/**
 * Runs in the document head before the first paint, so a phone's platform is known before the band picks which store to show.
 */
export const APPS_SCRIPT = `try{var d=document.documentElement;var u=navigator.userAgent;d.dataset.platform=/iPhone|iPad|iPod/.test(u)?'ios':/Android/.test(u)?'android':''}catch(e){}`
