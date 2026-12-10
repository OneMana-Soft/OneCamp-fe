/* Studio sound: Opus's bandwidth extension (libopus 1.6.1, dnn/osce.c osce_bwe)
 * for one microphone, 10 ms at a time: 160 samples at 16 kHz in, 480 at 48 kHz
 * out, both 16-bit. The weights (dnn/bbwenet_data.c) are compiled in, so
 * nothing is read at run time. The worklet (studio-worklet-*.js) writes
 * studio_in(), calls studio_process() and reads studio_out(). Built by
 * build.sh beside it. */
#include <stdlib.h>
#include "arch.h"
#include "cpu_support.h"
#include "osce_structs.h"
#include "osce.h"
#include "silk/structs.h"

typedef struct {
  OSCEModel model;
  silk_OSCE_BWE_struct state;
  int arch;
  opus_int16 in[160];
  opus_int16 out[480];
} Studio;

Studio *studio_create(void) {
  Studio *s = calloc(1, sizeof(Studio));
  if (!s) return NULL;
  s->arch = opus_select_arch();
  if (osce_load_models(&s->model, NULL, s->arch) != 0) {
    free(s);
    return NULL;
  }
  osce_bwe_reset(&s->state);
  return s;
}

opus_int16 *studio_in(Studio *s) { return s->in; }
opus_int16 *studio_out(Studio *s) { return s->out; }
void studio_process(Studio *s) { osce_bwe(&s->model, &s->state, s->out, s->in, 160, s->arch); }
void studio_reset(Studio *s) { osce_bwe_reset(&s->state); }
void studio_destroy(Studio *s) { free(s); }
