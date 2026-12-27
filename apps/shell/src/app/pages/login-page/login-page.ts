import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';

@Component({
  selector: 'app-login-page',
  templateUrl: './login-page.html',
  styleUrl: './login-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginPage {
  private readonly auth = inject(AuthService);

  protected readonly errorMessage = this.auth.errorMessage;
  protected readonly redirecting = signal(false);

  protected async signInWithGoogle(): Promise<void> {
    if (this.redirecting()) {
      return;
    }

    this.redirecting.set(true);
    try {
      const started = await this.auth.signInWithGoogle();
      if (!started) {
        this.redirecting.set(false);
      }
    } catch {
      this.redirecting.set(false);
    }
  }
}
