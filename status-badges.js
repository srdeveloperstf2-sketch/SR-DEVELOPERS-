/* Shared CRM status labels and colors. Text is escaped because labels can come from records. */
(function exposeStatusBadge(root){
  const tones = new Map([
    ['new','new'], ['hot','hot'], ['hot lead','hot'], ['warm','warm'], ['warm lead','warm'], ['cold','cold'], ['cold lead','cold'],
    ['contacted','info'], ['qualified','info'], ['approved','info'],
    ['site visit','visit'], ['site visit scheduled','visit'], ['visit scheduled','visit'], ['scheduled','visit'],
    ['pending','pending'], ['reserved','pending'], ['token received','pending'], ['hold','pending'], ['on hold','pending'],
    ['overdue','overdue'], ['missed','missed'],
    ['booked','success'], ['confirmed','success'], ['paid','success'], ['completed','success'], ['complete','success'], ['available','success'], ['active','success'],
    ['cancelled','neutral'], ['canceled','neutral'], ['lost','neutral'], ['inactive','neutral'],
    ['online','online'], ['offline','offline'], ['delivered','success']
  ]);
  const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
  root.srStatusBadge = value => {
    const label = String(value ?? '').trim() || 'Unknown';
    const tone = tones.get(label.toLowerCase()) || 'neutral';
    return '<span class="tag status-badge status-' + tone + '">' + escapeHtml(label) + '</span>';
  };
})(window);

