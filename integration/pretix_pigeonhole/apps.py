from django.apps import AppConfig


class PigeonholeApp(AppConfig):
    name = 'pretix_pigeonhole'
    verbose_name = 'Pigeonhole'

    class PretixPluginMeta:
        name = 'Pigeonhole'
        author = 'Pigeonhole'
        category = 'PAYMENT'
        version = '0.1.0'
        description = 'Receive workshop payments on Stellar testnet.'

    def ready(self):
        from . import payment  # noqa: F401
