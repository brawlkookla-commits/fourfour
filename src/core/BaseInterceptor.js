export class BaseInterceptor {
  constructor(name) {
    // Защита от прямого создания абстрактного класса
    if (new.target === BaseInterceptor) {
      throw new Error('BaseInterceptor — абстрактный класс, нельзя создать его экземпляр напрямую');
    }
    this.name = name;
    this.isActive = false;
  }

  // Полиморфный метод запуска (переопределяется в наследниках)
  start() {
    this.isActive = true;
    console.log(`[${this.name}] Перехватчик запущен`);
  }

  stop() {
    this.isActive = false;
  }
}