// 신년회 장소 회전테이블 웹앱
// 같은 프로젝트에 HTML 파일 "index"를 만들고 restaurant-turntable.html 내용을 붙여 넣으세요.
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('오블리브 저녁 신년회 어디에서 할까?')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
