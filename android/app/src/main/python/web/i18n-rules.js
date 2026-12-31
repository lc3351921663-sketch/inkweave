/* 墨织 InkWeave · 语言规则（带数字的拼接串，词典无法精确匹配时用正则换算） */
window.IW_RULES = [
  [/^第\s*(\d+)\s*\/\s*(\d+)\s*章\s*·\s*([\s\S]+)$/, 'Ch. $1 / $2 · $3'],
  [/^第\s*(\d+)\s*章\s*·\s*([\s\S]+)$/, 'Chapter $1 · $2'],
  [/^第\s*(\d+)\s*章$/, 'Chapter $1'],
  [/^第\s*(\d+)\s*\/\s*(\d+)\s*章$/, 'Ch. $1 / $2'],
  [/^(\d[\d,]*)\s*字$/, '$1 chars'],
  [/^(\d+)\s*章$/, '$1 chapters'],
  [/^已读\s*(\d+)%$/, 'read $1%'],
  [/^(\d+)\s*本参考书$/, '$1 reference books'],
  [/^(\d+)\s*条$/, '$1 items'],
  [/^(\d+)\s*条待收$/, '$1 open'],
  [/^(\d+)\s*分钟前$/, '$1 min ago'],
  [/^(\d+)\s*小时前$/, '$1 h ago'],
  [/^(\d+)\s*天前$/, '$1 d ago'],
  [/^(\d+)\s*秒前$/, '$1 s ago'],
  [/^(\d+)\s*%$/, '$1%'],
  [/^(\d+)\s*\/\s*(\d+)$/, '$1 / $2'],
  [/^书架\s*·\s*(\d+)\s*本\s*·\s*共\s*([\d,]+)\s*字$/, 'Bookshelf · $1 books · $2 chars'],
  [/^(\d+)\s*本\s*·\s*共\s*([\d,]+)\s*字$/, '$1 books · $2 chars'],
  [/^(佚名|([^·]{1,12}))\s*·\s*(\d+)\s*章\s*·\s*([\d,]+)\s*字(\s*·\s*([A-Za-z0-9\-]+))?$/,
    function (m) {
      var author = m[1] === '佚名' ? 'Anonymous' : m[1];
      return author + ' · ' + m[3] + ' chapters · ' + m[4] + ' chars' + (m[6] ? ' · ' + m[6] : '');
    }],
  [/^(\d+)\s*章\s*·\s*([\d,]+)\s*字(\s*·\s*([A-Za-z0-9\-]+))?$/, '$1 chapters · $2 chars$3'],
  [/^读到第\s*(\d+)\s*章\s*·\s*(\d+)%$/, 'Read to ch. $1 · $2%'],
  [/^(\d+)\s*分钟$/, '$1 min'],
  [/^([^·]{1,12})\s*·\s*(\d+)\s*章$/, '$1 · $2 chapters'],
  [/^展开全部\s*(\d+)\s*章（当前显示前\s*(\d+)\s*章）$/, 'Show all $1 chapters (first $2 shown)'],
  [/^重新识别章节\s*·《([\s\S]+)》$/, 'Re-detect chapters · $1'],
  [/^正在并入《([\s\S]+)》…$/, 'Merging into $1…'],
  [/^已重新识别《([\s\S]+)》：(\d+)\s*章$/, 'Re-detected $1: $2 chapters'],
  [/^已并入《([\s\S]+)》：现共\s*(\d+)\s*章，跳过重复\s*(\d+)\s*章$/, 'Merged into $1: $2 chapters, $3 duplicates skipped'],
  [/^已并入《([\s\S]+)》：现共\s*(\d+)\s*章$/, 'Merged into $1: $2 chapters'],
  [/^《([\s\S]+)》\s*·\s*(\d+)\s*章\s*·\s*([\d,]+)\s*字$/, '$1 · $2 chapters · $3 chars']
];